import { describe, expect, it } from 'bun:test';
import {
  collectOwnedAttachmentObjectKeys,
  completeClaimedUploadReservation,
  countObjectKeyReferences,
  deleteAccountAndOwnedBotsInTransaction,
  effectiveOfficialStorageEnforcement,
  prepareAccountResourceDeletion,
  reportedOfficialUsedBytes,
  reservationCleanupKeys,
  resolveOfficialStorageState,
  storageReservationDependsOnPro,
  uploadReservationCanBeCancelled,
  uploadReservationGrantWasReplaced,
  type UploadReservationManifestItem,
} from './service';
import { RESOURCE_ERROR_CODES } from './errors';

const manifest: UploadReservationManifestItem[] = [
  {
    uuid: 'original',
    role: 'original',
    stagingKey: 'users/user/staging/session/original.jpg',
    finalKey: 'users/user/uploads/original.jpg',
    declaredBytes: '12',
    contentType: 'image/jpeg',
    billable: true,
  },
  {
    uuid: 'cover',
    role: 'compressed',
    stagingKey: 'users/user/compressed/cover.jpg',
    finalKey: 'users/user/compressed/cover.jpg',
    declaredBytes: null,
    contentType: 'image/jpeg',
    billable: false,
  },
];

describe('resource cleanup helpers', () => {
  it('never enables official enforcement before reconciliation completes', () => {
    expect(effectiveOfficialStorageEnforcement('enforce', 'pending')).toBe('observe');
    expect(effectiveOfficialStorageEnforcement('enforce', 'failed')).toBe('observe');
    expect(effectiveOfficialStorageEnforcement('enforce', 'complete')).toBe('enforce');
    expect(effectiveOfficialStorageEnforcement('observe', 'complete')).toBe('observe');
  });
  it('does not report a placeholder zero before the user baseline is authoritative', () => {
    expect(reportedOfficialUsedBytes(null, 'running')).toBeNull();
    expect(
      reportedOfficialUsedBytes({ usedBytes: 123n, reconciledAt: null }, 'running')
    ).toBeNull();
    expect(
      reportedOfficialUsedBytes(
        { usedBytes: 123n, reconciledAt: new Date('2026-08-14T00:00:00.000Z') },
        'running'
      )
    ).toBe('123');
    expect(reportedOfficialUsedBytes(null, 'complete')).toBe('0');
  });
  it('collects staging keys and optionally final keys without duplicates', () => {
    expect(reservationCleanupKeys(manifest, false)).toEqual([
      'users/user/staging/session/original.jpg',
      'users/user/compressed/cover.jpg',
    ]);
    expect(reservationCleanupKeys(manifest, true)).toEqual([
      'users/user/staging/session/original.jpg',
      'users/user/uploads/original.jpg',
      'users/user/compressed/cover.jpg',
    ]);
  });

  it('collects every owned legacy attachment role without accepting foreign keys', () => {
    expect(
      collectOwnedAttachmentObjectKeys(
        {
          key: 'users/user/uploads/original.heic',
          compressKey: 'users/user/compressed/cover.jpg',
          posterKey: 'users/user/posters/poster.jpg',
          pairedVideoKey: 'users/user/uploads/live.mov',
          livePhotoVideoKey: 'users/user/uploads/live.mov',
          livePhoto: { pairedVideoKey: 'users/user/uploads/nested.mov' },
          unrelated: 'users/other/uploads/foreign.jpg',
        },
        'user'
      )
    ).toEqual([
      'users/user/uploads/original.heic',
      'users/user/compressed/cover.jpg',
      'users/user/posters/poster.jpg',
      'users/user/uploads/live.mov',
      'users/user/uploads/nested.mov',
    ]);
  });

  it('preserves duplicate keys so batch deletion can release every reference', () => {
    const first = collectOwnedAttachmentObjectKeys(
      { key: 'users/user/uploads/shared.jpg' },
      'user'
    );
    const second = collectOwnedAttachmentObjectKeys(
      { key: 'users/user/uploads/shared.jpg' },
      'user'
    );
    expect([...first, ...second]).toEqual([
      'users/user/uploads/shared.jpg',
      'users/user/uploads/shared.jpg',
    ]);
    expect(countObjectKeyReferences([...first, ...second])).toEqual(
      new Map([['users/user/uploads/shared.jpg', 2]])
    );
  });

  it('collects attachment keys across both bot and owner prefixes when transferred', () => {
    expect(
      collectOwnedAttachmentObjectKeys(
        {
          key: 'users/owner-1/uploads/avatar.jpg',
          compressKey: 'users/bot-1/compressed/note.webp',
          unrelated: 'users/stranger/uploads/foreign.jpg',
        },
        ['bot-1', 'owner-1']
      )
    ).toEqual(['users/owner-1/uploads/avatar.jpg', 'users/bot-1/compressed/note.webp']);
  });

  it('prepareAccountResourceDeletion queues bot objects/legacy keys and credits owner quota', async () => {
    const ownerId = '11111111-1111-4111-8111-111111111111';
    const botId = '22222222-2222-4222-8222-222222222222';
    const outboxKeys: string[] = [];
    let storageAccountCredited = false;
    let selectCall = 0;

    const tx = {
      select: () => ({
        from: () => ({
          where: () => {
            const idx = selectCall++;
            if (idx === 0) {
              // users lock
              return { limit: () => ({ for: async () => [{ id: botId }] }) };
            }
            if (idx === 1) {
              // bots owner lookup
              return { limit: async () => [{ ownerId }] };
            }
            if (idx === 2) {
              // resourceStorageObjects
              return {
                for: async () => [
                  {
                    storageIdentity: 'primary',
                    objectKey: `users/${botId}/uploads/doc.png`,
                    actualBytes: 4096n,
                    billable: true,
                  },
                ],
              };
            }
            if (idx === 3) {
              // legacy attachments (including transferred owner-prefixed avatar)
              return Promise.resolve([
                {
                  details: {
                    key: `users/${ownerId}/uploads/bot-avatar.webp`,
                  },
                },
              ]);
            }
            // active reservations
            return { for: async () => [] };
          },
        }),
      }),
      insert: () => ({
        values: (val: { objectKey: string }) => {
          outboxKeys.push(val.objectKey);
          return { onConflictDoUpdate: async () => undefined };
        },
      }),
      delete: () => ({ where: async () => undefined }),
      update: () => ({
        set: () => ({
          where: async () => {
            storageAccountCredited = true;
          },
        }),
      }),
    };

    await prepareAccountResourceDeletion(botId, tx);

    expect(outboxKeys).toEqual([
      `users/${ownerId}/uploads/bot-avatar.webp`,
      `users/${botId}/uploads/doc.png`,
    ]);
    expect(storageAccountCredited).toBe(true);
  });

  it('deleteAccountAndOwnedBotsInTransaction cleans up owned bot actors before deleting owner', async () => {
    const ownerId = '11111111-1111-4111-8111-111111111111';
    const botId = '22222222-2222-4222-8222-222222222222';
    let deleteCount = 0;
    let selectCall = 0;

    const tx = {
      select: () => ({
        from: () => ({
          where: () => {
            const idx = selectCall++;
            if (idx === 0) {
              // ownedBots query
              return { for: async () => [{ actorUserId: botId }] };
            }
            // prepareAccountResourceDeletion calls for botId then ownerId:
            // Return empty lockedUser so we focus on orchestration & deletion sequence
            return { limit: () => ({ for: async () => [] }) };
          },
        }),
      }),
      delete: () => ({
        where: async () => {
          deleteCount += 1;
        },
      }),
    };

    await deleteAccountAndOwnedBotsInTransaction(tx, ownerId);
    // 1 delete for owned bot shadow users + 1 delete for the owner user
    expect(deleteCount).toBe(2);
  });
});

describe('attachment finalize leases', () => {
  const transactionReturning = (reservation: Record<string, unknown>) =>
    ({
      select: () => ({
        from: () => ({
          where: () => ({
            limit: () => ({ for: async () => [reservation] }),
          }),
        }),
      }),
    }) as any;

  const completionParams = {
    batchId: '11111111-1111-4111-8111-111111111111',
    leaseToken: '22222222-2222-4222-8222-222222222222',
    objects: [],
    reservationId: '33333333-3333-4333-8333-333333333333',
    result: {},
    userId: '44444444-4444-4444-8444-444444444444',
  };

  it('rolls back a stale transaction after another request completes the reservation', async () => {
    await expect(
      completeClaimedUploadReservation(
        completionParams,
        transactionReturning({ status: 'completed', result: { winner: true } })
      )
    ).rejects.toMatchObject({
      code: RESOURCE_ERROR_CODES.attachmentBatchFinalizing,
      status: 503,
    });
  });

  it('rejects a transaction whose lease token was replaced', async () => {
    await expect(
      completeClaimedUploadReservation(
        completionParams,
        transactionReturning({
          status: 'finalizing',
          finalizingBatchId: completionParams.batchId,
          finalizingLeaseToken: '55555555-5555-4555-8555-555555555555',
        })
      )
    ).rejects.toMatchObject({
      code: RESOURCE_ERROR_CODES.attachmentBatchFinalizing,
      status: 503,
    });
  });

  it('does not report cancellation while a finalize lease is active', () => {
    let thrown: unknown;
    try {
      uploadReservationCanBeCancelled(
        {
          status: 'finalizing',
          finalizingLeaseExpiresAt: new Date('2026-09-07T00:02:00.000Z'),
        },
        new Date('2026-09-07T00:00:00.000Z')
      );
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toMatchObject({
      code: RESOURCE_ERROR_CODES.attachmentBatchFinalizing,
      status: 503,
    });
  });

  it('allows cancellation to supersede an expired finalize lease', () => {
    expect(
      uploadReservationCanBeCancelled(
        {
          status: 'finalizing',
          finalizingLeaseExpiresAt: new Date('2026-09-06T23:59:59.000Z'),
        },
        new Date('2026-09-07T00:00:00.000Z')
      )
    ).toBe(true);
  });

  it('revalidates a Pro-derived reservation against a newer inactive grant', () => {
    const now = new Date('2026-08-26T00:00:00.000Z');
    const reservation = {
      grantEntitlementExpiresAt: new Date('2026-09-01T00:00:00.000Z'),
      grantProDerived: true,
      grantRevision: 4,
    };

    expect(
      uploadReservationGrantWasReplaced(reservation, { revision: 5, status: 'inactive' }, now)
    ).toBe(true);
    expect(
      uploadReservationGrantWasReplaced(reservation, { revision: 5, status: 'active' }, now)
    ).toBe(false);
    expect(
      uploadReservationGrantWasReplaced(
        { ...reservation, grantEntitlementExpiresAt: null },
        { revision: 5, status: 'none' },
        now
      )
    ).toBe(true);
  });
});

describe('official storage limits', () => {
  it('keeps unlimited users uploadable after they exceed either free or Pro quotas', () => {
    for (const limitBytes of [500_000_000n, 10_000_000_000n]) {
      expect(
        resolveOfficialStorageState({
          enforcement: 'enforce',
          reportedUsedBytes: '12000000000',
          usedBytes: 12_000_000_000n,
          reservedBytes: 1_000n,
          limitBytes,
          unlimited: true,
        })
      ).toEqual({
        enforcement: 'enforce',
        usedBytes: '12000000000',
        reservedBytes: '1000',
        limitBytes: null,
        overLimit: false,
        canUpload: true,
      });
    }
  });

  it('restores enforcement against the supplied free or Pro quota after unlimited is revoked', () => {
    const free = resolveOfficialStorageState({
      enforcement: 'enforce',
      reportedUsedBytes: '500000000',
      usedBytes: 500_000_000n,
      reservedBytes: 0n,
      limitBytes: 500_000_000n,
      unlimited: false,
    });
    const pro = resolveOfficialStorageState({
      enforcement: 'enforce',
      reportedUsedBytes: '500000000',
      usedBytes: 500_000_000n,
      reservedBytes: 0n,
      limitBytes: 10_000_000_000n,
      unlimited: false,
    });

    expect(free).toMatchObject({
      limitBytes: '500000000',
      overLimit: true,
      canUpload: false,
    });
    expect(pro).toMatchObject({
      limitBytes: '10000000000',
      overLimit: false,
      canUpload: true,
    });
  });

  it('only binds a reservation to Pro when its storage quota depends on Pro', () => {
    const unlimited = resolveOfficialStorageState({
      enforcement: 'enforce',
      reportedUsedBytes: '12000000000',
      usedBytes: 12_000_000_000n,
      reservedBytes: 0n,
      limitBytes: 10_000_000_000n,
      unlimited: true,
    });
    const bounded = resolveOfficialStorageState({
      enforcement: 'enforce',
      reportedUsedBytes: '500000000',
      usedBytes: 500_000_000n,
      reservedBytes: 0n,
      limitBytes: 10_000_000_000n,
      unlimited: false,
    });

    expect(storageReservationDependsOnPro({ source: 'official_pro', storage: unlimited })).toBe(
      false
    );
    expect(storageReservationDependsOnPro({ source: 'official_pro', storage: bounded })).toBe(true);
    expect(storageReservationDependsOnPro({ source: 'official_free', storage: bounded })).toBe(
      false
    );
  });
});
