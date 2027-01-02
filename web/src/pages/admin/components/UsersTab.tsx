import { BotIcon } from '@/components/icons/BotIcon';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DeleteConfirmDialog } from '@/components/ui/delete-confirm-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { adminUpdateBotGovernance } from '@/features/bots/api';
import { useProfile } from '@/state/profile';
import { del, get, put } from '@/utils/api';
import {
  ArrowDown,
  ArrowUp,
  Ban,
  CheckCircle2,
  Ellipsis,
  ExternalLink,
  Loader,
  KeyRound,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import useSWR from 'swr';
import AdminSettingsPanel from '../settings/AdminSettingsPanel';
import UserPermissionsDialog from './UserPermissionsDialog';

interface User {
  id: string;
  username: string;
  email: string | null;
  nickname: string | null;
  avatar: string | null;
  role: string;
  accountType?: 'human' | 'bot';
  isBot?: boolean;
  certified: boolean;
  botVisibility?: 'public' | 'unlisted' | 'owner_only' | null;
  botStatus?: 'active' | 'disabled' | null;
  botAdminDisabled?: boolean | null;
  botOfficial?: boolean | null;
  botSemanticIndexEnabled?: boolean | null;
  botOwnerUsername?: string | null;
  roteCount: number;
  attachmentCount: number;
  createdAt: string;
  updatedAt: string;
}

interface UsersResponse {
  users: User[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
}

type SortField = 'createdAt' | 'username' | 'email';
type SortOrder = 'asc' | 'desc';

interface UsersTabProps {
  onSavingChange?: (saving: boolean) => void;
}

export default function UsersTab({ onSavingChange }: UsersTabProps) {
  const { t } = useTranslation('translation', { keyPrefix: 'pages.admin.users' });
  const profile = useProfile();
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [sortField, setSortField] = useState<SortField>('createdAt');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
  const [deleteUserId, setDeleteUserId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [certificationUserId, setCertificationUserId] = useState<string | null>(null);
  const [permissionUser, setPermissionUser] = useState<User | null>(null);

  const isSuperAdmin = profile?.role === 'super_admin';

  // 构建查询参数
  const queryParams = new URLSearchParams({
    page: currentPage.toString(),
    limit: '10',
    ...(searchQuery && { search: searchQuery }),
    sortField: sortField,
    sortOrder: sortOrder,
  });

  const { data, isLoading, mutate } = useSWR<UsersResponse>(
    `/admin/users?${queryParams.toString()}`,
    async (url: string) => {
      const res = await get(url);
      return res.data as UsersResponse;
    }
  );

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
    setCurrentPage(1); // 排序改变时重置到第一页
  };

  const handleCertifyUser = async (userId: string) => {
    setCertificationUserId(userId);
    try {
      await put(`/admin/users/${userId}/certification`);
      toast.success(t('certifyUserSuccess'));
      mutate();
    } catch (error: any) {
      const errorMessage =
        error?.response?.data?.message ||
        error?.message ||
        error?.response?.data?.error ||
        'Unknown error';
      toast.error(t('certifyUserFailed', { error: errorMessage }));
    } finally {
      setCertificationUserId(null);
    }
  };

  const handleUncertifyUser = async (userId: string) => {
    setCertificationUserId(userId);
    try {
      await del(`/admin/users/${userId}/certification`);
      toast.success(t('uncertifyUserSuccess'));
      mutate();
    } catch (error: any) {
      const errorMessage =
        error?.response?.data?.message ||
        error?.message ||
        error?.response?.data?.error ||
        'Unknown error';
      toast.error(t('uncertifyUserFailed', { error: errorMessage }));
    } finally {
      setCertificationUserId(null);
    }
  };

  const handleUpdateBotGovernance = async (
    userId: string,
    payload: { official?: boolean; adminDisabled?: boolean; semanticIndexEnabled?: boolean }
  ) => {
    setCertificationUserId(userId);
    try {
      await adminUpdateBotGovernance(userId, payload);
      toast.success(t('botGovernanceUpdated'));
      mutate();
    } catch (error: any) {
      const errorMessage = error?.response?.data?.message || error?.message || 'Unknown error';
      toast.error(t('botGovernanceFailed', { error: errorMessage }));
    } finally {
      setCertificationUserId(null);
    }
  };

  const handleDeleteUser = async () => {
    if (!deleteUserId) return;

    setIsDeleting(true);
    try {
      await del(`/admin/users/${deleteUserId}`);
      toast.success(t('deleteSuccess'));
      mutate();
      setDeleteUserId(null);
    } catch (error: any) {
      const errorMessage =
        error?.response?.data?.message ||
        error?.message ||
        error?.response?.data?.error ||
        'Unknown error';
      toast.error(t('deleteFailed', { error: errorMessage }));
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSearch = (value: string) => {
    setSearchQuery(value);
    setCurrentPage(1); // 重置到第一页
  };

  const formatDate = (dateString: string) =>
    new Date(dateString).toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });

  const SortIcon = ({ field }: { field: SortField }) => {
    if (sortField !== field) return null;
    return sortOrder === 'asc' ? (
      <ArrowUp className="ml-1 size-3" />
    ) : (
      <ArrowDown className="ml-1 size-3" />
    );
  };

  return (
    <AdminSettingsPanel
      header={
        <CardHeader className="pb-0">
          <CardTitle>{t('title')}</CardTitle>
          <CardDescription>{t('description')}</CardDescription>
        </CardHeader>
      }
    >
      <div className="divide-y">
        {/* 搜索栏 */}
        <div className="flex items-center gap-2 px-6 py-4">
          <div className="relative flex-1">
            <Search className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2" />
            <Input
              placeholder={t('searchPlaceholder')}
              value={searchQuery}
              onChange={(e) => handleSearch(e.target.value)}
              className="pl-9"
            />
          </div>
        </div>

        {/* 表格 */}
        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader className="size-6 animate-spin" />
          </div>
        ) : !data || data.users.length === 0 ? (
          <div className="text-muted-foreground py-8 text-center">
            {searchQuery ? t('noUsersFound') : t('noUsers')}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <Table className="min-w-[1100px] [&_td:first-child]:pl-6 [&_td:last-child]:pr-6 [&_th:first-child]:pl-6 [&_th:last-child]:pr-6">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('table.avatar')}</TableHead>
                    <TableHead
                      className="cursor-pointer select-none"
                      onClick={() => handleSort('username')}
                    >
                      <div className="flex items-center">
                        {t('table.username')}
                        <SortIcon field="username" />
                      </div>
                    </TableHead>
                    <TableHead>{t('table.email')}</TableHead>
                    <TableHead>{t('table.nickname')}</TableHead>
                    <TableHead>{t('table.role')}</TableHead>
                    <TableHead>{t('table.certification')}</TableHead>
                    <TableHead className="whitespace-nowrap">{t('table.roteCount')}</TableHead>
                    <TableHead className="whitespace-nowrap">
                      {t('table.attachmentCount')}
                    </TableHead>
                    <TableHead
                      className="cursor-pointer select-none"
                      onClick={() => handleSort('createdAt')}
                    >
                      <div className="flex items-center">
                        {t('table.createdAt')}
                        <SortIcon field="createdAt" />
                      </div>
                    </TableHead>
                    <TableHead className="text-right">{t('table.actions')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.users.map((user) => {
                    const isBotUser = Boolean(user.isBot || user.accountType === 'bot');
                    return (
                      <TableRow key={user.id}>
                        <TableCell>
                          <Avatar className="size-8">
                            <AvatarImage src={user.avatar || undefined} alt={user.username} />
                            <AvatarFallback>{user.username.charAt(0).toUpperCase()}</AvatarFallback>
                          </Avatar>
                        </TableCell>
                        <TableCell
                          className="cursor-pointer font-medium hover:underline"
                          onClick={() => {
                            window.open(`/${user.username}`, '_blank');
                          }}
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <span>{user.username}</span>
                            {isBotUser && (
                              <BotIcon official={Boolean(user.botOfficial)} showTooltip={false} />
                            )}
                          </span>
                        </TableCell>
                        <TableCell>
                          {isBotUser && user.botOwnerUsername
                            ? `@${user.botOwnerUsername}`
                            : user.email}
                        </TableCell>
                        <TableCell>{user.nickname || '-'}</TableCell>
                        <TableCell>
                          {isBotUser ? (
                            user.botAdminDisabled ? (
                              <Badge variant="destructive">{t('table.botSuspended')}</Badge>
                            ) : user.botStatus === 'disabled' ? (
                              <Badge variant="outline">{t('table.botDisabled')}</Badge>
                            ) : (
                              <Badge variant="secondary">{t('table.bot')}</Badge>
                            )
                          ) : (
                            <Badge variant="outline">{user.role}</Badge>
                          )}
                        </TableCell>
                        <TableCell>
                          {user.certified ? (
                            <Badge variant="default" className="gap-1">
                              <CheckCircle2 className="size-3" />
                              {t('table.certified')}
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="gap-1">
                              <X className="size-3" />
                              {t('table.uncertified')}
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">{user.roteCount ?? 0}</TableCell>
                        <TableCell className="whitespace-nowrap">
                          {user.attachmentCount ?? 0}
                        </TableCell>
                        <TableCell>{formatDate(user.createdAt)}</TableCell>
                        <TableCell className="text-right">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="sm">
                                <Ellipsis className="size-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem
                                onClick={() => {
                                  window.open(`/${user.username}`, '_blank');
                                }}
                              >
                                <ExternalLink className="mr-2 size-4" />
                                {t('table.homepage')}
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => setPermissionUser(user)}>
                                <KeyRound className="mr-2 size-4" />
                                {t('table.permissions')}
                              </DropdownMenuItem>
                              {isBotUser ? (
                                <>
                                  <DropdownMenuItem
                                    onClick={() =>
                                      void handleUpdateBotGovernance(user.id, {
                                        official: !user.botOfficial,
                                      })
                                    }
                                    disabled={certificationUserId === user.id}
                                  >
                                    {certificationUserId === user.id ? (
                                      <Loader className="size-4 animate-spin" />
                                    ) : (
                                      <CheckCircle2 className="size-4" />
                                    )}
                                    {user.botOfficial
                                      ? t('table.removeBotOfficial')
                                      : t('table.markBotOfficial')}
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onClick={() =>
                                      void handleUpdateBotGovernance(user.id, {
                                        adminDisabled: !user.botAdminDisabled,
                                      })
                                    }
                                    disabled={certificationUserId === user.id}
                                  >
                                    {certificationUserId === user.id ? (
                                      <Loader className="size-4 animate-spin" />
                                    ) : (
                                      <Ban className="size-4" />
                                    )}
                                    {user.botAdminDisabled
                                      ? t('table.unsuspendBot')
                                      : t('table.suspendBot')}
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onClick={() =>
                                      void handleUpdateBotGovernance(user.id, {
                                        semanticIndexEnabled: !user.botSemanticIndexEnabled,
                                      })
                                    }
                                    disabled={certificationUserId === user.id}
                                  >
                                    {certificationUserId === user.id ? (
                                      <Loader className="size-4 animate-spin" />
                                    ) : (
                                      <Sparkles className="size-4" />
                                    )}
                                    {user.botSemanticIndexEnabled
                                      ? t('table.disableBotSemantic')
                                      : t('table.enableBotSemantic')}
                                  </DropdownMenuItem>
                                </>
                              ) : !user.certified ? (
                                <DropdownMenuItem
                                  onClick={() => handleCertifyUser(user.id)}
                                  disabled={certificationUserId === user.id}
                                >
                                  {certificationUserId === user.id ? (
                                    <Loader className="mr-2 size-4 animate-spin" />
                                  ) : (
                                    <CheckCircle2 className="mr-2 size-4" />
                                  )}
                                  {t('table.certify')}
                                </DropdownMenuItem>
                              ) : (
                                <DropdownMenuItem
                                  onClick={() => handleUncertifyUser(user.id)}
                                  disabled={certificationUserId === user.id}
                                >
                                  {certificationUserId === user.id ? (
                                    <Loader className="mr-2 size-4 animate-spin" />
                                  ) : (
                                    <Ban className="mr-2 size-4" />
                                  )}
                                  {t('table.uncertify')}
                                </DropdownMenuItem>
                              )}
                              {isSuperAdmin && (
                                <DropdownMenuItem
                                  onClick={() => {
                                    if (user.role !== 'super_admin') {
                                      setDeleteUserId(user.id);
                                    }
                                  }}
                                  disabled={user.role === 'super_admin'}
                                  variant={user.role === 'super_admin' ? 'default' : 'destructive'}
                                >
                                  <Trash2 className="mr-2 size-4" />
                                  {t('table.delete')}
                                </DropdownMenuItem>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            {/* 分页 */}
            {data.pagination.pages > 1 && (
              <div className="flex items-center justify-between px-6 py-4">
                <div className="text-muted-foreground text-sm">
                  {t('pagination.showing', {
                    start: (data.pagination.page - 1) * data.pagination.limit + 1,
                    end: Math.min(
                      data.pagination.page * data.pagination.limit,
                      data.pagination.total
                    ),
                    total: data.pagination.total,
                  })}
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={currentPage === 1}
                  >
                    {t('pagination.previous')}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setCurrentPage((p) => Math.min(data.pagination.pages, p + 1))}
                    disabled={currentPage === data.pagination.pages}
                  >
                    {t('pagination.next')}
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <DeleteConfirmDialog
        open={Boolean(deleteUserId)}
        onOpenChange={(open) => {
          if (!open) setDeleteUserId(null);
        }}
        title={t('deleteConfirm.title')}
        description={t('deleteConfirm.description')}
        cancelLabel={t('deleteConfirm.cancel')}
        confirmLabel={t('deleteConfirm.confirm')}
        deletingLabel={t('deleteConfirm.deleting')}
        isDeleting={isDeleting}
        onConfirm={handleDeleteUser}
      />
      <UserPermissionsDialog
        user={permissionUser}
        onClose={() => setPermissionUser(null)}
        canManage={isSuperAdmin}
        onSavingChange={onSavingChange}
      />
    </AdminSettingsPanel>
  );
}
