import { randomUUID } from 'crypto';
import { and, count, eq, inArray, sql } from 'drizzle-orm';
import type { User } from '../drizzle/schema';
import {
  attachments,
  billingGrants,
  bots,
  resourceStorageAccounts,
  resourceManagementState,
  resourceStorageObjects,
  resourceCleanupOutbox,
  resourceUploadReservations,
  rolePermissionPolicies,
  userPermissionOverrides,
  userOpenKeys,
  users,
} from '../drizzle/schema';
import db from '../utils/drizzle';
import { billingConfig } from '../billing/runtimeConfig';
import { resolveCapabilitiesFromRecords } from '../authz/capabilityService';
import { RESOURCE_ERROR_CODES, ResourcePolicyError } from './errors';

export const OFFICIAL_FREE_STORAGE_BYTES = BigInt(500_000_000);
export const OFFICIAL_FREE_OPENKEY_CREATION_THRESHOLD = 1;

type Management = 'unmanaged' | 'official';
type Source = 'unmanaged' | 'official_free' | 'official_pro' | 'role_exempt';

export type ResourceState = {
  management: Management;
  source: Source;
  storage: {
    enforcement: 'off' | 'observe' | 'enforce';
    usedBytes: string | null;
    reservedBytes: string | null;
    limitBytes: string | null;
    overLimit: boolean | null;
    canUpload: boolean;
  };
  openKey: {
    policy: 'unmanaged' | 'threshold' | 'unlimited';
    creationThreshold: number | null;
    existingCount: number;
    canCreate: boolean;
  };
};

export function reservationCleanupKeys(
  manifest: readonly UploadReservationManifestItem[],
  includeFinalKeys: boolean
): string[] {
  return [
    ...new Set(
      manifest.flatMap((item) =>
        includeFinalKeys ? [item.stagingKey, item.finalKey] : [item.stagingKey]
      )
    ),
  ];
}

export function collectOwnedAttachmentObjectKeys(
  details: unknown,
  userIdOrIds: string | readonly string[]
): string[] {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return [];
  const ownerIds = typeof userIdOrIds === 'string' ? [userIdOrIds] : [...userIdOrIds];
  if (ownerIds.length === 0) return [];
  const prefixes = ownerIds.map((id) => `users/${id}/`);
  const record = details as Record<string, unknown>;
  const livePhoto =
    record.livePhoto && typeof record.livePhoto === 'object' && !Array.isArray(record.livePhoto)
      ? (record.livePhoto as Record<string, unknown>)
      : undefined;
  return [
    ...new Set(
      [
        record.key,
        record.compressKey,
        record.posterKey,
        record.pairedVideoKey,
        record.livePhotoVideoKey,
        livePhoto?.pairedVideoKey,
      ].filter(
        (value): value is string =>
          typeof value === 'string' && prefixes.some((prefix) => value.startsWith(prefix))
      )
    ),
  ];
}

export async function transferAttachmentStorageObjectsInTransaction(
  transaction: any,
  fromUserId: string,
  toUserId: string,
  objectKeys: readonly string[]
): Promise<void> {
  const uniqueKeys = [...new Set(objectKeys)];
  if (uniqueKeys.length === 0 || fromUserId === toUserId) return;
  await transaction
    .update(resourceStorageObjects)
    .set({ ownerId: toUserId, updatedAt: new Date() })
    .where(
      and(
        eq(resourceStorageObjects.storageIdentity, 'primary'),
        eq(resourceStorageObjects.ownerId, fromUserId),
        inArray(resourceStorageObjects.objectKey, uniqueKeys)
      )
    );
}

export async function enqueueStorageObjectCleanup(
  transaction: any,
  objectKeys: readonly string[],
  nextAttemptAt = new Date()
) {
  for (const objectKey of new Set(objectKeys)) {
    await transaction
      .insert(resourceCleanupOutbox)
      .values({ storageIdentity: 'primary', objectKey, nextAttemptAt })
      .onConflictDoUpdate({
        target: [resourceCleanupOutbox.storageIdentity, resourceCleanupOutbox.objectKey],
        set: { attempts: 0, nextAttemptAt, completedAt: null, lastError: null },
      });
  }
}

export async function assertManagedStorageWritable(executor: Pick<typeof db, 'select'> = db) {
  if (!billingConfig.enabled) return;
  const [state] = await executor
    .select({ cleanupFuseTripped: resourceManagementState.cleanupFuseTripped })
    .from(resourceManagementState)
    .where(eq(resourceManagementState.id, 'official'))
    .limit(1);
  if (state?.cleanupFuseTripped) {
    throw new ResourcePolicyError(RESOURCE_ERROR_CODES.storageBackendUnsupported, 503);
  }
}

export async function cancelPendingUploadReservationsForUser(
  userId: string,
  transactionOverride?: any
) {
  const execute = async (transaction: any) => {
    const activeReservations = await transaction
      .select()
      .from(resourceUploadReservations)
      .where(
        and(
          eq(resourceUploadReservations.userId, userId),
          inArray(resourceUploadReservations.status, ['pending', 'finalizing'])
        )
      )
      .for('update');
    if (activeReservations.length === 0) return;
    const now = new Date();
    for (const reservation of activeReservations) {
      await cancelLockedUploadReservation(transaction, reservation, now);
    }
  };
  if (transactionOverride) await execute(transactionOverride);
  else await db.transaction(execute);
}

function isRoleExempt(role: string): boolean {
  return role === 'super_admin';
}

function requestedOfficialStorageEnforcement(): 'observe' | 'enforce' {
  const value = process.env.RESOURCE_OFFICIAL_STORAGE_ENFORCEMENT ?? 'observe';
  if (value !== 'observe' && value !== 'enforce') {
    throw new Error('RESOURCE_OFFICIAL_STORAGE_ENFORCEMENT must be observe or enforce');
  }
  return value;
}

export function effectiveOfficialStorageEnforcement(
  requested: 'observe' | 'enforce',
  reconciliationStatus: string | null | undefined
): 'observe' | 'enforce' {
  return requested === 'enforce' && reconciliationStatus === 'complete' ? 'enforce' : 'observe';
}

export function reportedOfficialUsedBytes(
  account: Pick<typeof resourceStorageAccounts.$inferSelect, 'usedBytes' | 'reconciledAt'> | null,
  reconciliationStatus: string | null | undefined
): string | null {
  if (account?.reconciledAt || reconciliationStatus === 'complete') {
    return (account?.usedBytes ?? BigInt(0)).toString();
  }
  return null;
}

export function resolveOfficialStorageState(params: {
  enforcement: 'observe' | 'enforce';
  reportedUsedBytes: string | null;
  usedBytes: bigint;
  reservedBytes: bigint;
  limitBytes: bigint;
  unlimited: boolean;
}): ResourceState['storage'] {
  if (params.unlimited) {
    return {
      enforcement: params.enforcement,
      usedBytes: params.reportedUsedBytes,
      reservedBytes: params.reservedBytes.toString(),
      limitBytes: null,
      overLimit: false,
      canUpload: true,
    };
  }

  const overLimit = params.usedBytes + params.reservedBytes >= params.limitBytes;
  return {
    enforcement: params.enforcement,
    usedBytes: params.reportedUsedBytes,
    reservedBytes: params.reservedBytes.toString(),
    limitBytes: params.limitBytes.toString(),
    overLimit,
    canUpload: params.enforcement !== 'enforce' || !overLimit,
  };
}

export function storageReservationDependsOnPro(
  state: Pick<ResourceState, 'source' | 'storage'>
): boolean {
  return state.source === 'official_pro' && state.storage.limitBytes !== null;
}

function grantIsUsable(grant: typeof billingGrants.$inferSelect | null, now: Date): boolean {
  return Boolean(
    grant &&
    (grant.status === 'active' || grant.status === 'grace_period') &&
    grant.leaseExpiresAt &&
    now.getTime() < grant.leaseExpiresAt.getTime() &&
    grant.benefits
  );
}

async function resolveQuotaAccountUser(
  executor: Pick<typeof db, 'select'>,
  userId: string
): Promise<{ quotaUserId: string; role: string } | null> {
  const [bot] = await executor
    .select({ ownerId: bots.ownerId })
    .from(bots)
    .where(eq(bots.actorUserId, userId))
    .limit(1);
  const targetId = bot?.ownerId ?? userId;
  const [targetUser] = await executor
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(eq(users.id, targetId))
    .limit(1);
  if (!targetUser) return null;
  return { quotaUserId: targetUser.id, role: targetUser.role };
}

async function resolveStateWithExecutor(
  executor: Pick<typeof db, 'select'>,
  user: Pick<User, 'id' | 'role'>,
  now: Date
): Promise<ResourceState> {
  const quotaTarget = await resolveQuotaAccountUser(executor, user.id);
  const effectiveUserId = quotaTarget?.quotaUserId ?? user.id;
  const effectiveRole = quotaTarget?.role ?? user.role;

  if (billingConfig.enabled) {
    const [[grant], [account], [keyCount], [managementState], rolePolicies, userOverrides] =
      await Promise.all([
        executor
          .select()
          .from(billingGrants)
          .where(eq(billingGrants.userId, effectiveUserId))
          .limit(1),
        executor
          .select()
          .from(resourceStorageAccounts)
          .where(eq(resourceStorageAccounts.userId, effectiveUserId))
          .limit(1),
        executor
          .select({ value: count() })
          .from(userOpenKeys)
          .where(eq(userOpenKeys.userid, effectiveUserId)),
        executor
          .select({ reconciliationStatus: resourceManagementState.reconciliationStatus })
          .from(resourceManagementState)
          .where(eq(resourceManagementState.id, 'official'))
          .limit(1),
        executor
          .select({
            permission: rolePermissionPolicies.permission,
            effect: rolePermissionPolicies.effect,
          })
          .from(rolePermissionPolicies)
          .where(eq(rolePermissionPolicies.role, effectiveRole)),
        executor
          .select({
            permission: userPermissionOverrides.permission,
            effect: userPermissionOverrides.effect,
            expiresAt: userPermissionOverrides.expiresAt,
          })
          .from(userPermissionOverrides)
          .where(eq(userPermissionOverrides.userid, effectiveUserId)),
      ]);
    const existingCount = Number(keyCount?.value ?? 0);
    const enforcement = effectiveOfficialStorageEnforcement(
      requestedOfficialStorageEnforcement(),
      managementState?.reconciliationStatus
    );
    const reportedUsed = reportedOfficialUsedBytes(
      account ?? null,
      managementState?.reconciliationStatus
    );
    const pro = grantIsUsable(grant ?? null, now);
    const limit = pro ? BigInt(grant!.benefits!.storage.quotaBytes) : OFFICIAL_FREE_STORAGE_BYTES;
    const used = account?.usedBytes ?? BigInt(0);
    const reserved = account?.reservedBytes ?? BigInt(0);
    const capabilities = resolveCapabilitiesFromRecords({
      role: effectiveRole,
      rolePolicies,
      userOverrides,
      billingGrant: grant ?? null,
      now,
    });
    const unlimitedStorage = capabilities['resource.storage.unlimited'].allowed;
    const roleExempt = isRoleExempt(effectiveRole);
    return {
      management: 'official',
      source:
        roleExempt && unlimitedStorage ? 'role_exempt' : pro ? 'official_pro' : 'official_free',
      storage: resolveOfficialStorageState({
        enforcement,
        reportedUsedBytes: reportedUsed,
        usedBytes: used,
        reservedBytes: reserved,
        limitBytes: limit,
        unlimited: unlimitedStorage,
      }),
      openKey:
        roleExempt || pro
          ? { policy: 'unlimited', creationThreshold: null, existingCount, canCreate: true }
          : {
              policy: 'threshold',
              creationThreshold: OFFICIAL_FREE_OPENKEY_CREATION_THRESHOLD,
              existingCount,
              canCreate: existingCount < OFFICIAL_FREE_OPENKEY_CREATION_THRESHOLD,
            },
    };
  }

  return {
    management: 'unmanaged',
    source: 'unmanaged',
    storage: {
      enforcement: 'off',
      usedBytes: null,
      reservedBytes: null,
      limitBytes: null,
      overLimit: null,
      canUpload: true,
    },
    openKey: {
      policy: 'unmanaged',
      creationThreshold: null,
      existingCount: 0,
      canCreate: true,
    },
  };
}

export function getResourceState(user: Pick<User, 'id' | 'role'>, now = new Date()) {
  return resolveStateWithExecutor(db, user, now);
}

export async function getResourceStateForUserId(userId: string, now = new Date()) {
  const [user] = await db
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user) throw new Error('User not found');
  return resolveStateWithExecutor(db, user as User, now);
}

export async function createOpenKeyWithResourcePolicy(
  userId: string,
  permissions: string[] = ['SENDROTE']
) {
  return db.transaction(async (transaction) => {
    const [user] = await transaction
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
      .for('update');
    if (!user) throw new Error('User not found');
    const state = await resolveStateWithExecutor(transaction as any, user as User, new Date());
    if (!state.openKey.canCreate) {
      throw new ResourcePolicyError(RESOURCE_ERROR_CODES.openKeyCreationBlocked, 409);
    }
    const [openKey] = await transaction
      .insert(userOpenKeys)
      .values({ userid: userId, permissions, createdAt: sql`now()`, updatedAt: sql`now()` })
      .returning();
    return openKey;
  });
}

export async function reserveStorageBytes(userId: string, bytes: bigint): Promise<void> {
  if (bytes < BigInt(0)) throw new Error('bytes must be non-negative');
  if (!billingConfig.enabled) return;
  await db.transaction(async (transaction) => {
    const [user] = await transaction
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
      .for('update');
    if (!user) throw new Error('User not found');
    const state = await resolveStateWithExecutor(transaction as any, user as User, new Date());
    if (state.storage.limitBytes !== null) {
      const used = BigInt(state.storage.usedBytes ?? '0');
      const reserved = BigInt(state.storage.reservedBytes ?? '0');
      if (used + reserved + bytes > BigInt(state.storage.limitBytes)) {
        throw new ResourcePolicyError(RESOURCE_ERROR_CODES.storageQuotaExceeded, 413);
      }
    }
    const quotaUserId =
      (await resolveQuotaAccountUser(transaction as any, userId))?.quotaUserId ?? userId;
    await transaction
      .insert(resourceStorageAccounts)
      .values({ userId: quotaUserId, reservedBytes: bytes })
      .onConflictDoUpdate({
        target: resourceStorageAccounts.userId,
        set: {
          reservedBytes: sql`${resourceStorageAccounts.reservedBytes} + ${bytes}`,
          updatedAt: new Date(),
        },
      });
  });
}

export type UploadReservationManifestItem = {
  uuid: string;
  role: 'original' | 'paired_video' | 'compressed' | 'poster';
  stagingKey: string;
  finalKey: string;
  declaredBytes: string | null;
  contentType: string;
  billable: boolean;
};
export type UploadReservationRecord = Omit<
  typeof resourceUploadReservations.$inferSelect,
  'manifest'
> & { manifest: UploadReservationManifestItem[] };

export type UploadReservationFinalizeClaim =
  | { kind: 'completed'; result: unknown }
  | {
      kind: 'claimed';
      leaseToken: string;
      reservation: UploadReservationRecord;
    };

const FINALIZE_LEASE_DURATION_MS = 2 * 60 * 1000;

export function reservationCleanupNotBefore(
  reservation: {
    credentialExpiresAt: Date | null;
    finalizingLeaseExpiresAt: Date | null;
  },
  now: Date
): Date {
  return [reservation.credentialExpiresAt, reservation.finalizingLeaseExpiresAt].reduce(
    (latest: Date, candidate) => (candidate && candidate > latest ? candidate : latest),
    now
  );
}

async function cancelLockedUploadReservation(
  transaction: any,
  reservation: typeof resourceUploadReservations.$inferSelect,
  now: Date
): Promise<void> {
  const cleanupAt = reservationCleanupNotBefore(reservation, now);
  const releaseChargeNow = cleanupAt.getTime() <= now.getTime();
  if (releaseChargeNow) {
    const quotaUserId =
      (await resolveQuotaAccountUser(transaction as any, reservation.userId))?.quotaUserId ??
      reservation.userId;
    await transaction
      .update(resourceStorageAccounts)
      .set({
        reservedBytes: sql`GREATEST(0, ${resourceStorageAccounts.reservedBytes} - ${reservation.reservedBytes})`,
        updatedAt: now,
      })
      .where(eq(resourceStorageAccounts.userId, quotaUserId));
  }
  await enqueueStorageObjectCleanup(
    transaction,
    reservationCleanupKeys(reservation.manifest as UploadReservationManifestItem[], true),
    cleanupAt
  );
  await transaction
    .update(resourceUploadReservations)
    .set({
      status: releaseChargeNow ? 'cancelled' : 'cancelling',
      finalizingBatchId: null,
      finalizingLeaseToken: null,
      finalizingLeaseExpiresAt: null,
      completedAt: now,
      expiresAt: releaseChargeNow ? reservation.expiresAt : cleanupAt,
      reservedBytes: releaseChargeNow ? BigInt(0) : reservation.reservedBytes,
    })
    .where(eq(resourceUploadReservations.id, reservation.id));
}

async function cancelReservationIfGrantWasReplaced(
  transaction: any,
  reservation: typeof resourceUploadReservations.$inferSelect,
  now: Date
): Promise<boolean> {
  if (
    !billingConfig.enabled ||
    !reservation.grantProDerived ||
    reservation.grantRevision === null ||
    (reservation.grantEntitlementExpiresAt !== null &&
      reservation.grantEntitlementExpiresAt.getTime() <= now.getTime())
  ) {
    return false;
  }
  const [current] = await transaction
    .select({
      revision: billingGrants.revision,
      status: billingGrants.status,
    })
    .from(billingGrants)
    .where(eq(billingGrants.userId, reservation.userId))
    .limit(1);
  const replacedEarly = uploadReservationGrantWasReplaced(reservation, current, now);
  if (!replacedEarly) return false;

  await cancelLockedUploadReservation(transaction, reservation, now);
  return true;
}

export function uploadReservationGrantWasReplaced(
  reservation: Pick<
    typeof resourceUploadReservations.$inferSelect,
    'grantProDerived' | 'grantRevision' | 'grantEntitlementExpiresAt'
  >,
  current: Pick<typeof billingGrants.$inferSelect, 'revision' | 'status'> | undefined,
  now: Date
): boolean {
  return Boolean(
    reservation.grantProDerived &&
    reservation.grantRevision !== null &&
    (reservation.grantEntitlementExpiresAt === null ||
      reservation.grantEntitlementExpiresAt.getTime() > now.getTime()) &&
    current &&
    current.revision > reservation.grantRevision &&
    current.status !== 'active' &&
    current.status !== 'grace_period'
  );
}

/** Revalidates a Pro-derived reservation after the caller has locked the user row. */
export async function assertUploadReservationGrantCurrent(
  transaction: any,
  reservation: typeof resourceUploadReservations.$inferSelect,
  now = new Date()
): Promise<void> {
  if (!billingConfig.enabled || !reservation.grantProDerived) return;
  const [current] = await transaction
    .select({ revision: billingGrants.revision, status: billingGrants.status })
    .from(billingGrants)
    .where(eq(billingGrants.userId, reservation.userId))
    .limit(1);
  if (uploadReservationGrantWasReplaced(reservation, current, now)) {
    throw new ResourcePolicyError(RESOURCE_ERROR_CODES.uploadReservationExpired, 409);
  }
}

/**
 * Claims a short finalize lease without keeping a database transaction open
 * while object storage is inspected and staging objects are promoted.
 */
export async function claimUploadReservationForFinalize(params: {
  userId: string;
  reservationId: string;
  batchId: string;
  now?: Date;
}): Promise<UploadReservationFinalizeClaim> {
  const now = params.now ?? new Date();
  const outcome = await db.transaction(
    async (transaction): Promise<UploadReservationFinalizeClaim | { kind: 'expired' }> => {
      const [reservation] = await transaction
        .select()
        .from(resourceUploadReservations)
        .where(
          and(
            eq(resourceUploadReservations.id, params.reservationId),
            eq(resourceUploadReservations.userId, params.userId)
          )
        )
        .limit(1)
        .for('update');

      if (!reservation) {
        throw new ResourcePolicyError(RESOURCE_ERROR_CODES.uploadManifestMismatch);
      }
      if (reservation.status === 'completed') {
        return { kind: 'completed', result: reservation.result };
      }
      if (reservation.expiresAt.getTime() <= now.getTime()) {
        await cancelLockedUploadReservation(transaction, reservation, now);
        return { kind: 'expired' } as const;
      }
      if (await cancelReservationIfGrantWasReplaced(transaction, reservation, now)) {
        return { kind: 'expired' } as const;
      }

      const activeLease =
        reservation.status === 'finalizing' &&
        reservation.finalizingLeaseExpiresAt !== null &&
        reservation.finalizingLeaseExpiresAt.getTime() > now.getTime();
      if (activeLease) {
        // Concurrent callers must retry the same idempotency key after the short
        // lease holder commits; this is not a manifest corruption signal.
        throw new ResourcePolicyError(RESOURCE_ERROR_CODES.attachmentBatchFinalizing, 503);
      }
      if (reservation.status !== 'pending' && reservation.status !== 'finalizing') {
        throw new ResourcePolicyError(RESOURCE_ERROR_CODES.uploadManifestMismatch);
      }

      const leaseToken = randomUUID();
      const finalizingLeaseExpiresAt = new Date(now.getTime() + FINALIZE_LEASE_DURATION_MS);
      await transaction
        .update(resourceUploadReservations)
        .set({
          status: 'finalizing',
          finalizingBatchId: params.batchId,
          finalizingLeaseToken: leaseToken,
          finalizingLeaseExpiresAt,
        })
        .where(eq(resourceUploadReservations.id, reservation.id));

      return {
        kind: 'claimed',
        leaseToken,
        reservation: {
          ...reservation,
          status: 'finalizing',
          finalizingBatchId: params.batchId,
          finalizingLeaseToken: leaseToken,
          finalizingLeaseExpiresAt,
          manifest: reservation.manifest as UploadReservationManifestItem[],
        },
      };
    }
  );
  if (outcome.kind === 'expired') {
    throw new ResourcePolicyError(RESOURCE_ERROR_CODES.uploadReservationExpired, 409);
  }
  return outcome;
}

export async function releaseUploadReservationFinalizeClaim(params: {
  userId: string;
  reservationId: string;
  batchId: string;
  leaseToken: string;
}): Promise<void> {
  await db
    .update(resourceUploadReservations)
    .set({
      status: 'pending',
      finalizingBatchId: null,
      finalizingLeaseToken: null,
      finalizingLeaseExpiresAt: null,
    })
    .where(
      and(
        eq(resourceUploadReservations.id, params.reservationId),
        eq(resourceUploadReservations.userId, params.userId),
        eq(resourceUploadReservations.status, 'finalizing'),
        eq(resourceUploadReservations.finalizingBatchId, params.batchId),
        eq(resourceUploadReservations.finalizingLeaseToken, params.leaseToken)
      )
    );
}

export async function createUploadReservation(params: {
  id: string;
  userId: string;
  manifest: UploadReservationManifestItem[];
  expiresAt: Date;
  credentialExpiresAt?: Date;
  trackUnmanaged?: boolean;
}): Promise<boolean> {
  await assertManagedStorageWritable();
  return db.transaction(async (transaction) => {
    const [user] = await transaction
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(eq(users.id, params.userId))
      .limit(1)
      .for('update');
    if (!user) throw new Error('User not found');
    const state = await resolveStateWithExecutor(transaction as any, user as User, new Date());
    if (
      (state.management === 'unmanaged' || state.storage.enforcement === 'off') &&
      !params.trackUnmanaged
    )
      return false;
    const reservedBytes = params.manifest.reduce(
      (sum, item) => sum + (item.billable ? BigInt(item.declaredBytes ?? '0') : BigInt(0)),
      BigInt(0)
    );
    if (state.storage.enforcement === 'enforce' && state.storage.limitBytes !== null) {
      const projected =
        BigInt(state.storage.usedBytes ?? '0') +
        BigInt(state.storage.reservedBytes ?? '0') +
        reservedBytes;
      if (projected > BigInt(state.storage.limitBytes)) {
        throw new ResourcePolicyError(RESOURCE_ERROR_CODES.storageQuotaExceeded, 413);
      }
    }
    const quotaUserId =
      (await resolveQuotaAccountUser(transaction as any, params.userId))?.quotaUserId ??
      params.userId;
    const grant = billingConfig.enabled
      ? ((
          await transaction
            .select({
              revision: billingGrants.revision,
              status: billingGrants.status,
              entitlementExpiresAt: billingGrants.entitlementExpiresAt,
            })
            .from(billingGrants)
            .where(eq(billingGrants.userId, quotaUserId))
            .limit(1)
        )[0] ?? null)
      : null;
    await transaction.insert(resourceUploadReservations).values({
      id: params.id,
      userId: params.userId,
      grantRevision: grant?.revision ?? null,
      grantProDerived: storageReservationDependsOnPro(state),
      grantEntitlementExpiresAt: grant?.entitlementExpiresAt ?? null,
      manifest: params.manifest,
      reservedBytes,
      expiresAt: params.expiresAt,
      credentialExpiresAt: params.credentialExpiresAt ?? null,
    });
    await transaction
      .insert(resourceStorageAccounts)
      .values({ userId: quotaUserId, reservedBytes })
      .onConflictDoUpdate({
        target: resourceStorageAccounts.userId,
        set: {
          reservedBytes: sql`${resourceStorageAccounts.reservedBytes} + ${reservedBytes}`,
          updatedAt: new Date(),
        },
      });
    return true;
  });
}

export async function appendUploadReservation(params: {
  id: string;
  userId: string;
  item?: UploadReservationManifestItem;
  reserveBytes: bigint;
  expiresAt: Date;
}): Promise<boolean> {
  await assertManagedStorageWritable();
  const outcome = await db.transaction(async (transaction): Promise<boolean | 'expired'> => {
    const now = new Date();
    const [user] = await transaction
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(eq(users.id, params.userId))
      .limit(1)
      .for('update');
    if (!user) throw new Error('User not found');
    const state = await resolveStateWithExecutor(transaction as any, user as User, now);
    if (state.management === 'unmanaged' || state.storage.enforcement === 'off') return false;
    const [existing] = await transaction
      .select()
      .from(resourceUploadReservations)
      .where(eq(resourceUploadReservations.id, params.id))
      .limit(1)
      .for('update');
    if (existing && (existing.userId !== params.userId || existing.status !== 'pending')) {
      throw new ResourcePolicyError(RESOURCE_ERROR_CODES.uploadManifestMismatch);
    }
    const quotaUserId =
      (await resolveQuotaAccountUser(transaction as any, params.userId))?.quotaUserId ??
      params.userId;
    if (existing?.expiresAt && existing.expiresAt.getTime() <= now.getTime()) {
      await transaction
        .update(resourceStorageAccounts)
        .set({
          reservedBytes: sql`GREATEST(0, ${resourceStorageAccounts.reservedBytes} - ${existing.reservedBytes})`,
          updatedAt: now,
        })
        .where(eq(resourceStorageAccounts.userId, quotaUserId));
      await enqueueStorageObjectCleanup(
        transaction,
        reservationCleanupKeys(existing.manifest as UploadReservationManifestItem[], true)
      );
      await transaction
        .update(resourceUploadReservations)
        .set({ status: 'expired', completedAt: now })
        .where(eq(resourceUploadReservations.id, existing.id));
      return 'expired';
    }
    if (
      existing &&
      billingConfig.enabled &&
      existing.grantProDerived &&
      existing.grantRevision !== null &&
      existing.grantEntitlementExpiresAt !== null &&
      existing.grantEntitlementExpiresAt.getTime() > now.getTime()
    ) {
      const [currentGrant] = await transaction
        .select({ revision: billingGrants.revision, status: billingGrants.status })
        .from(billingGrants)
        .where(eq(billingGrants.userId, quotaUserId))
        .limit(1);
      if (
        currentGrant &&
        currentGrant.revision > existing.grantRevision &&
        currentGrant.status !== 'active' &&
        currentGrant.status !== 'grace_period'
      ) {
        await transaction
          .update(resourceStorageAccounts)
          .set({
            reservedBytes: sql`GREATEST(0, ${resourceStorageAccounts.reservedBytes} - ${existing.reservedBytes})`,
            updatedAt: now,
          })
          .where(eq(resourceStorageAccounts.userId, quotaUserId));
        await enqueueStorageObjectCleanup(
          transaction,
          reservationCleanupKeys(existing.manifest as UploadReservationManifestItem[], true)
        );
        await transaction
          .update(resourceUploadReservations)
          .set({ status: 'cancelled', completedAt: now })
          .where(eq(resourceUploadReservations.id, existing.id));
        return 'expired';
      }
    }
    if (state.storage.enforcement === 'enforce' && state.storage.limitBytes !== null) {
      const projected =
        BigInt(state.storage.usedBytes ?? '0') +
        BigInt(state.storage.reservedBytes ?? '0') +
        params.reserveBytes;
      if (projected > BigInt(state.storage.limitBytes)) {
        throw new ResourcePolicyError(RESOURCE_ERROR_CODES.storageQuotaExceeded, 413);
      }
    }
    if (existing) {
      const manifest = existing.manifest as UploadReservationManifestItem[];
      await transaction
        .update(resourceUploadReservations)
        .set({
          manifest: params.item ? [...manifest, params.item] : manifest,
          reservedBytes: existing.reservedBytes + params.reserveBytes,
        })
        .where(eq(resourceUploadReservations.id, params.id));
    } else {
      const grant = billingConfig.enabled
        ? (
            await transaction
              .select({
                revision: billingGrants.revision,
                entitlementExpiresAt: billingGrants.entitlementExpiresAt,
              })
              .from(billingGrants)
              .where(eq(billingGrants.userId, quotaUserId))
              .limit(1)
          )[0]
        : null;
      await transaction.insert(resourceUploadReservations).values({
        id: params.id,
        userId: params.userId,
        manifest: params.item ? [params.item] : [],
        reservedBytes: params.reserveBytes,
        expiresAt: params.expiresAt,
        grantRevision: grant?.revision ?? null,
        grantProDerived: storageReservationDependsOnPro(state),
        grantEntitlementExpiresAt: grant?.entitlementExpiresAt ?? null,
      });
    }
    await transaction
      .insert(resourceStorageAccounts)
      .values({ userId: quotaUserId, reservedBytes: params.reserveBytes })
      .onConflictDoUpdate({
        target: resourceStorageAccounts.userId,
        set: {
          reservedBytes: sql`${resourceStorageAccounts.reservedBytes} + ${params.reserveBytes}`,
          updatedAt: new Date(),
        },
      });
    return true;
  });
  if (outcome === 'expired') {
    throw new ResourcePolicyError(RESOURCE_ERROR_CODES.uploadReservationExpired, 409);
  }
  return outcome;
}

export async function cancelUploadReservation(userId: string, id: string) {
  await db.transaction(async (transaction) => {
    const [reservation] = await transaction
      .select()
      .from(resourceUploadReservations)
      .where(
        and(eq(resourceUploadReservations.id, id), eq(resourceUploadReservations.userId, userId))
      )
      .limit(1)
      .for('update');
    if (!reservation) return;
    const now = new Date();
    if (!uploadReservationCanBeCancelled(reservation, now)) return;
    await cancelLockedUploadReservation(transaction, reservation, now);
  });
}

export function uploadReservationCanBeCancelled(
  reservation: Pick<
    typeof resourceUploadReservations.$inferSelect,
    'status' | 'finalizingLeaseExpiresAt'
  >,
  now: Date
): boolean {
  const hasActiveFinalizeLease =
    reservation.status === 'finalizing' &&
    reservation.finalizingLeaseExpiresAt !== null &&
    reservation.finalizingLeaseExpiresAt.getTime() > now.getTime();
  if (hasActiveFinalizeLease) {
    throw new ResourcePolicyError(RESOURCE_ERROR_CODES.attachmentBatchFinalizing, 503);
  }
  return reservation.status === 'pending' || reservation.status === 'finalizing';
}

export async function getPendingUploadReservation(
  userId: string,
  reservationId: string,
  transactionOverride?: any,
  lock = false
): Promise<UploadReservationRecord | null> {
  const executor = transactionOverride ?? db;
  let query = executor
    .select()
    .from(resourceUploadReservations)
    .where(
      and(
        eq(resourceUploadReservations.id, reservationId),
        eq(resourceUploadReservations.userId, userId)
      )
    )
    .limit(1);
  if (lock) query = query.for('update');
  const [reservation] = (await query) as Array<typeof resourceUploadReservations.$inferSelect>;
  if (!reservation) return null;
  if (reservation.status === 'completed') {
    return { ...reservation, manifest: reservation.manifest as UploadReservationManifestItem[] };
  }
  if (reservation.status !== 'pending') return null;
  if (reservation.expiresAt.getTime() <= Date.now()) {
    throw new ResourcePolicyError(RESOURCE_ERROR_CODES.uploadReservationExpired, 409);
  }
  if (
    billingConfig.enabled &&
    reservation.grantProDerived &&
    reservation.grantRevision !== null &&
    (reservation.grantEntitlementExpiresAt === null ||
      reservation.grantEntitlementExpiresAt.getTime() > Date.now())
  ) {
    const [current] = await executor
      .select({
        revision: billingGrants.revision,
        status: billingGrants.status,
        leaseExpiresAt: billingGrants.leaseExpiresAt,
      })
      .from(billingGrants)
      .where(eq(billingGrants.userId, userId))
      .limit(1);
    const replacedEarly =
      current !== undefined &&
      current.revision > reservation.grantRevision &&
      current.status !== 'active' &&
      current.status !== 'grace_period';
    if (replacedEarly) {
      if (transactionOverride) {
        await cancelLockedUploadReservation(transactionOverride, reservation, new Date());
      } else {
        await cancelUploadReservation(userId, reservationId);
      }
      throw new ResourcePolicyError(RESOURCE_ERROR_CODES.uploadReservationExpired, 409);
    }
  }
  return {
    ...reservation,
    manifest: reservation.manifest as UploadReservationManifestItem[],
  };
}

export async function refreshUploadReservationCredentialExpiry(
  userId: string,
  reservationId: string,
  requestedExpiry: Date
) {
  await assertManagedStorageWritable();
  try {
    return await db.transaction(async (transaction) => {
      const reservation = await getPendingUploadReservation(
        userId,
        reservationId,
        transaction,
        true
      );
      if (!reservation || reservation.status !== 'pending') {
        throw new ResourcePolicyError(RESOURCE_ERROR_CODES.uploadManifestMismatch);
      }
      const credentialExpiresAt = new Date(
        Math.min(requestedExpiry.getTime(), reservation.expiresAt.getTime())
      );
      // S3 signatures have whole-second precision; refuse a refresh rather than
      // rounding a sub-second remainder beyond the absolute reservation deadline.
      if (credentialExpiresAt.getTime() - Date.now() < 1000) {
        throw new ResourcePolicyError(RESOURCE_ERROR_CODES.uploadReservationExpired, 409);
      }
      await transaction
        .update(resourceUploadReservations)
        .set({ credentialExpiresAt })
        .where(eq(resourceUploadReservations.id, reservation.id));
      return { ...reservation, credentialExpiresAt };
    });
  } catch (error) {
    if (
      error instanceof ResourcePolicyError &&
      error.code === RESOURCE_ERROR_CODES.uploadReservationExpired
    ) {
      await cancelUploadReservation(userId, reservationId);
    }
    throw error;
  }
}

export async function completeUploadReservation(
  params: {
    userId: string;
    reservationId: string;
    result: unknown;
    objects: Array<UploadReservationManifestItem & { actualBytes: bigint }>;
  },
  transactionOverride?: any
): Promise<void> {
  const execute = async (transaction: any) => {
    const [reservation] = await transaction
      .select()
      .from(resourceUploadReservations)
      .where(
        and(
          eq(resourceUploadReservations.id, params.reservationId),
          eq(resourceUploadReservations.userId, params.userId)
        )
      )
      .limit(1)
      .for('update');
    if (!reservation) throw new ResourcePolicyError(RESOURCE_ERROR_CODES.uploadManifestMismatch);
    if (reservation.status === 'completed') return;
    if (reservation.status !== 'pending') {
      throw new ResourcePolicyError(RESOURCE_ERROR_CODES.uploadManifestMismatch);
    }
    if (reservation.expiresAt.getTime() <= Date.now()) {
      throw new ResourcePolicyError(RESOURCE_ERROR_CODES.uploadReservationExpired);
    }
    const actualBillable = params.objects.reduce(
      (sum, object) => sum + (object.billable ? object.actualBytes : BigInt(0)),
      BigInt(0)
    );
    if (actualBillable > reservation.reservedBytes) {
      throw new ResourcePolicyError(RESOURCE_ERROR_CODES.uploadManifestMismatch);
    }
    for (const object of params.objects) {
      await transaction
        .insert(resourceStorageObjects)
        .values({
          ownerId: params.userId,
          storageIdentity: 'primary',
          objectKey: object.finalKey,
          role: object.role,
          actualBytes: object.actualBytes,
          billable: object.billable,
        })
        .onConflictDoUpdate({
          target: [resourceStorageObjects.storageIdentity, resourceStorageObjects.objectKey],
          set: { actualBytes: object.actualBytes, updatedAt: new Date() },
        });
    }
    await enqueueStorageObjectCleanup(
      transaction,
      params.objects
        .filter((object) => object.stagingKey !== object.finalKey)
        .map((object) => object.stagingKey),
      reservation.credentialExpiresAt ?? new Date()
    );
    const submittedStagingKeys = new Set(params.objects.map((object) => object.stagingKey));
    await enqueueStorageObjectCleanup(
      transaction,
      (reservation.manifest as UploadReservationManifestItem[])
        .filter((object) => !submittedStagingKeys.has(object.stagingKey))
        .map((object) => object.stagingKey),
      reservation.credentialExpiresAt ?? new Date()
    );
    const finalizeQuotaUserId =
      (await resolveQuotaAccountUser(transaction as any, params.userId))?.quotaUserId ??
      params.userId;
    await transaction
      .insert(resourceStorageAccounts)
      .values({ userId: finalizeQuotaUserId, usedBytes: actualBillable })
      .onConflictDoUpdate({
        target: resourceStorageAccounts.userId,
        set: {
          usedBytes: sql`${resourceStorageAccounts.usedBytes} + ${actualBillable}`,
          reservedBytes: sql`GREATEST(0, ${resourceStorageAccounts.reservedBytes} - ${reservation.reservedBytes})`,
          updatedAt: new Date(),
        },
      });
    await transaction
      .update(resourceUploadReservations)
      .set({ status: 'completed', result: params.result, completedAt: new Date() })
      .where(eq(resourceUploadReservations.id, reservation.id));
  };
  if (transactionOverride) await execute(transactionOverride);
  else await db.transaction(execute);
}

/** Completes a reservation previously claimed by the batch finalize path. */
export async function completeClaimedUploadReservation(
  params: {
    userId: string;
    reservationId: string;
    batchId: string;
    leaseToken: string;
    result: unknown;
    objects: Array<UploadReservationManifestItem & { actualBytes: bigint }>;
  },
  transactionOverride: any
): Promise<unknown> {
  const [reservation] = await transactionOverride
    .select()
    .from(resourceUploadReservations)
    .where(
      and(
        eq(resourceUploadReservations.id, params.reservationId),
        eq(resourceUploadReservations.userId, params.userId)
      )
    )
    .limit(1)
    .for('update');
  if (!reservation) {
    throw new ResourcePolicyError(RESOURCE_ERROR_CODES.uploadManifestMismatch);
  }
  if (reservation.status === 'completed') {
    throw new ResourcePolicyError(RESOURCE_ERROR_CODES.attachmentBatchFinalizing, 503);
  }
  if (
    reservation.status !== 'finalizing' ||
    reservation.finalizingBatchId !== params.batchId ||
    reservation.finalizingLeaseToken !== params.leaseToken
  ) {
    if (reservation.status === 'finalizing') {
      throw new ResourcePolicyError(RESOURCE_ERROR_CODES.attachmentBatchFinalizing, 503);
    }
    throw new ResourcePolicyError(RESOURCE_ERROR_CODES.uploadManifestMismatch);
  }
  if (reservation.expiresAt.getTime() <= Date.now()) {
    throw new ResourcePolicyError(RESOURCE_ERROR_CODES.uploadReservationExpired);
  }

  const actualBillable = params.objects.reduce(
    (sum, object) => sum + (object.billable ? object.actualBytes : BigInt(0)),
    BigInt(0)
  );
  if (actualBillable > reservation.reservedBytes) {
    throw new ResourcePolicyError(RESOURCE_ERROR_CODES.uploadManifestMismatch);
  }
  for (const object of params.objects) {
    await transactionOverride
      .insert(resourceStorageObjects)
      .values({
        ownerId: params.userId,
        storageIdentity: 'primary',
        objectKey: object.finalKey,
        role: object.role,
        actualBytes: object.actualBytes,
        billable: object.billable,
      })
      .onConflictDoUpdate({
        target: [resourceStorageObjects.storageIdentity, resourceStorageObjects.objectKey],
        set: { actualBytes: object.actualBytes, updatedAt: new Date() },
      });
  }
  await enqueueStorageObjectCleanup(
    transactionOverride,
    params.objects
      .filter((object) => object.stagingKey !== object.finalKey)
      .map((object) => object.stagingKey),
    reservation.credentialExpiresAt ?? new Date()
  );
  const submittedStagingKeys = new Set(params.objects.map((object) => object.stagingKey));
  await enqueueStorageObjectCleanup(
    transactionOverride,
    (reservation.manifest as UploadReservationManifestItem[])
      .filter((object) => !submittedStagingKeys.has(object.stagingKey))
      .map((object) => object.stagingKey),
    reservation.credentialExpiresAt ?? new Date()
  );
  const claimedQuotaUserId =
    (await resolveQuotaAccountUser(transactionOverride as any, params.userId))?.quotaUserId ??
    params.userId;
  await transactionOverride
    .insert(resourceStorageAccounts)
    .values({ userId: claimedQuotaUserId, usedBytes: actualBillable })
    .onConflictDoUpdate({
      target: resourceStorageAccounts.userId,
      set: {
        usedBytes: sql`${resourceStorageAccounts.usedBytes} + ${actualBillable}`,
        reservedBytes: sql`GREATEST(0, ${resourceStorageAccounts.reservedBytes} - ${reservation.reservedBytes})`,
        updatedAt: new Date(),
      },
    });
  await transactionOverride
    .update(resourceUploadReservations)
    .set({
      status: 'completed',
      result: params.result,
      completedAt: new Date(),
      finalizingLeaseExpiresAt: null,
      finalizingLeaseToken: null,
    })
    .where(eq(resourceUploadReservations.id, reservation.id));
  return params.result;
}

export function reservationIdFromStagingKey(key: string): string | null {
  return key.match(/\/staging\/([0-9a-f-]{36})\//i)?.[1] ?? null;
}

export async function releaseStorageObjectReferences(
  userId: string,
  objectKeys: string[],
  transactionOverride?: any
): Promise<string[]> {
  const releaseCounts = countObjectKeyReferences(objectKeys);
  if (releaseCounts.size === 0) return [];
  const execute = async (transaction: any) => {
    let released = BigInt(0);
    const trackedKeys: string[] = [];
    for (const [objectKey, releaseCount] of releaseCounts) {
      const [object] = await transaction
        .select()
        .from(resourceStorageObjects)
        .where(
          and(
            eq(resourceStorageObjects.storageIdentity, 'primary'),
            eq(resourceStorageObjects.objectKey, objectKey)
          )
        )
        .limit(1)
        .for('update');
      if (!object || object.ownerId !== userId) continue;
      trackedKeys.push(objectKey);
      if (object.referenceCount > releaseCount) {
        await transaction
          .update(resourceStorageObjects)
          .set({ referenceCount: object.referenceCount - releaseCount, updatedAt: new Date() })
          .where(eq(resourceStorageObjects.id, object.id));
        continue;
      }
      if (object.billable) released += object.actualBytes;
      await transaction
        .delete(resourceStorageObjects)
        .where(eq(resourceStorageObjects.id, object.id));
      await transaction
        .insert(resourceCleanupOutbox)
        .values({ storageIdentity: object.storageIdentity, objectKey })
        .onConflictDoUpdate({
          target: [resourceCleanupOutbox.storageIdentity, resourceCleanupOutbox.objectKey],
          set: { attempts: 0, nextAttemptAt: new Date(), completedAt: null, lastError: null },
        });
    }
    if (released > BigInt(0)) {
      const releaseQuotaUserId =
        (await resolveQuotaAccountUser(transaction as any, userId))?.quotaUserId ?? userId;
      await transaction
        .update(resourceStorageAccounts)
        .set({
          usedBytes: sql`GREATEST(0, ${resourceStorageAccounts.usedBytes} - ${released})`,
          updatedAt: new Date(),
        })
        .where(eq(resourceStorageAccounts.userId, releaseQuotaUserId));
    }
    return trackedKeys;
  };
  return transactionOverride ? execute(transactionOverride) : db.transaction(execute);
}

export function countObjectKeyReferences(objectKeys: readonly string[]): Map<string, number> {
  const releaseCounts = new Map<string, number>();
  for (const objectKey of objectKeys) {
    releaseCounts.set(objectKey, (releaseCounts.get(objectKey) ?? 0) + 1);
  }
  return releaseCounts;
}

export async function prepareAccountResourceDeletion(userId: string, transactionOverride?: any) {
  const execute = async (transaction: any) => {
    const [lockedUser] = await transaction
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
      .for('update');
    if (!lockedUser) return;

    const [botRow] = (await transaction
      .select({ ownerId: bots.ownerId })
      .from(bots)
      .where(eq(bots.actorUserId, userId))
      .limit(1)) as Array<{ ownerId: string }>;
    const allowedKeyOwnerIds = botRow?.ownerId ? [userId, botRow.ownerId] : [userId];

    const objects = (await transaction
      .select({
        storageIdentity: resourceStorageObjects.storageIdentity,
        objectKey: resourceStorageObjects.objectKey,
        actualBytes: resourceStorageObjects.actualBytes,
        billable: resourceStorageObjects.billable,
      })
      .from(resourceStorageObjects)
      .where(eq(resourceStorageObjects.ownerId, userId))
      .for('update')) as Array<{
      storageIdentity: string;
      objectKey: string;
      actualBytes: bigint;
      billable: boolean;
    }>;
    const trackedObjectKeys = new Set(objects.map(({ objectKey }) => objectKey));
    const releasedBillableBytes = objects.reduce(
      (sum, object) => sum + (object.billable ? object.actualBytes : BigInt(0)),
      BigInt(0)
    );

    const legacyAttachments = (await transaction
      .select({ details: attachments.details })
      .from(attachments)
      .where(eq(attachments.userid, userId))) as Array<{ details: unknown }>;
    await enqueueStorageObjectCleanup(
      transaction,
      legacyAttachments
        .flatMap(({ details }) => collectOwnedAttachmentObjectKeys(details, allowedKeyOwnerIds))
        .filter((objectKey) => !trackedObjectKeys.has(objectKey))
    );
    for (const object of objects) {
      await transaction
        .insert(resourceCleanupOutbox)
        .values({
          storageIdentity: object.storageIdentity,
          objectKey: object.objectKey,
        })
        .onConflictDoUpdate({
          target: [resourceCleanupOutbox.storageIdentity, resourceCleanupOutbox.objectKey],
          set: { attempts: 0, nextAttemptAt: new Date(), completedAt: null, lastError: null },
        });
    }
    await cancelPendingUploadReservationsForUser(userId, transaction);
    await transaction
      .delete(resourceStorageObjects)
      .where(eq(resourceStorageObjects.ownerId, userId));
    await transaction
      .delete(resourceStorageAccounts)
      .where(eq(resourceStorageAccounts.userId, userId));

    if (botRow?.ownerId && releasedBillableBytes > BigInt(0)) {
      await transaction
        .update(resourceStorageAccounts)
        .set({
          usedBytes: sql`GREATEST(0, ${resourceStorageAccounts.usedBytes} - ${releasedBillableBytes})`,
          updatedAt: new Date(),
        })
        .where(eq(resourceStorageAccounts.userId, botRow.ownerId));
    }
  };
  if (transactionOverride) await execute(transactionOverride);
  else await db.transaction(execute);
}

/**
 * Deletes an account along with any managed Bot actor accounts it owns inside a single
 * transaction, ensuring storage objects, pending upload reservations, and shadow actor
 * rows in `users` are never orphaned.
 */
export async function deleteAccountAndOwnedBotsInTransaction(transaction: any, userId: string) {
  const ownedBots = (await transaction
    .select({ actorUserId: bots.actorUserId })
    .from(bots)
    .where(eq(bots.ownerId, userId))
    .for('update')) as Array<{ actorUserId: string }>;

  for (const ownedBot of ownedBots) {
    await prepareAccountResourceDeletion(ownedBot.actorUserId, transaction);
  }
  if (ownedBots.length > 0) {
    await transaction.delete(users).where(
      and(
        inArray(
          users.id,
          ownedBots.map((bot) => bot.actorUserId)
        ),
        eq(users.accountType, 'bot')
      )
    );
  }

  await prepareAccountResourceDeletion(userId, transaction);
  await transaction.delete(users).where(eq(users.id, userId));
}
