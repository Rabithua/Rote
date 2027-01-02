import defaultCover from '@/assets/img/defaultCover.png';
import { BotIcon } from '@/components/icons/BotIcon';
import { RemoteImage } from '@/components/images/RemoteImage';
import { VerifiedIcon } from '@/components/icons/Verified';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/utils/cn';
import BotExplainerDialog from '@/features/bots/BotExplainerDialog';
import BotOwnerLink from '@/features/bots/BotOwnerLink';
import { subscribeToBot, unsubscribeFromBot } from '@/features/bots/api';
import { isBotMockEnabled, mockFetchBotProfile } from '@/features/bots/devMock';
import UserSidebarLinks from '@/components/common/UserSidebarLinks';
import NavBar from '@/components/layout/navBar';
import LoadingPlaceholder from '@/components/others/LoadingPlaceholder';
import PageRequestError from '@/components/others/PageRequestError';
import UserAvatar from '@/components/others/UserAvatar';
import RoteList from '@/components/rote/roteList';
import BlockedUserNotesState from '@/features/user-blocks/BlockedUserNotesState';
import { removeUserContentFromPages } from '@/features/user-blocks/cache';
import UserBlockMenu from '@/features/user-blocks/UserBlockMenu';
import { viewerAwareCacheKey } from '@/features/user-blocks/viewerCacheScope';
import ContainerWithSideBar from '@/layout/ContainerWithSideBar';
import { profileAtom } from '@/state/profile';
import type { ApiGetRotesParams, Profile, Rotes } from '@/types/main';
import { API_URL, get } from '@/utils/api';
import { isNotFoundError } from '@/utils/error';
import { useAPIGet, useAPIInfinite } from '@/utils/fetcher';
import { getRotesV2 } from '@/utils/roteApi';
import { Helmet } from '@dr.pogodin/react-helmet';
import Linkify from 'linkify-react';
import { Globe2, Loader, RefreshCw, Rss, Stars } from 'lucide-react';
import moment from 'moment';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { useAtomValue } from 'jotai';
import { toast } from 'sonner';

function UserPage() {
  const { t } = useTranslation('translation', { keyPrefix: 'pages.user' });
  const { t: tBot } = useTranslation('translation', { keyPrefix: 'bots.profile' });
  const navigate = useNavigate();
  const { username }: any = useParams();
  const currentProfile = useAtomValue(profileAtom);
  const [botExplainerOpen, setBotExplainerOpen] = useState(false);
  const [subscribing, setSubscribing] = useState(false);
  const {
    data: userInfo,
    isLoading,
    error,
    mutate: mutateUser,
  } = useAPIGet<Profile>(
    username ? viewerAwareCacheKey(`/users/${username}`, currentProfile?.id) : null,
    () => {
      if (import.meta.env.DEV && isBotMockEnabled() && username) {
        const mocked = mockFetchBotProfile(username);
        if (mocked) return Promise.resolve(mocked);
      }
      return get('/users/' + username).then((res) => res.data);
    },
    {
      onError: (err: unknown) => {
        if (isNotFoundError(err)) {
          navigate('/404', { replace: true });
        }
      },
    }
  );

  const hasValidUser = Boolean(
    userInfo && typeof userInfo === 'object' && userInfo.id && userInfo.username
  );
  const hasLoadFailure = Boolean(
    (error && !hasValidUser) || (!isLoading && !error && !hasValidUser)
  );

  const getPropsUserPublic = (
    pageIndex: number,
    _previousPageData: Rotes | null
  ): ApiGetRotesParams | null => ({
    apiType: 'userPublic',
    params: {
      username: username,
      skip: pageIndex * 20,
      limit: 20,
    },
  });

  const {
    data,
    mutate,
    loadMore,
    isLoading: isRoteLoading,
    isValidating,
  } = useAPIInfinite(getPropsUserPublic, getRotesV2, {
    initialSize: 0,
    revalidateFirstPage: false,
  });

  const refreshData = () => {
    if (isRoteLoading || isValidating) {
      return;
    }
    mutate();
  };

  const handleToggleBotSubscribe = async () => {
    if (!userInfo?.id || !userInfo.isBot || subscribing) return;
    const currentlySubscribed = userInfo.bot?.viewerHasSubscribed === true;
    setSubscribing(true);
    try {
      if (currentlySubscribed) {
        await unsubscribeFromBot(userInfo.id);
      } else {
        await subscribeToBot(userInfo.id);
      }
      await mutateUser(
        {
          ...userInfo,
          bot: userInfo.bot
            ? { ...userInfo.bot, viewerHasSubscribed: !currentlySubscribed }
            : userInfo.bot,
        },
        { revalidate: true }
      );
    } catch {
      toast.error(tBot('subscribeFailed'));
    } finally {
      setSubscribing(false);
    }
  };

  const handleBlockChanged = async (blocked: boolean) => {
    if (!userInfo) return;

    if (blocked) {
      await mutateUser(
        {
          ...userInfo,
          viewerHasBlocked: true,
          bot: userInfo.bot ? { ...userInfo.bot, viewerHasSubscribed: false } : userInfo.bot,
        },
        { revalidate: false }
      );
      await mutate(
        removeUserContentFromPages(data, {
          id: userInfo.id,
          username: userInfo.username,
        }),
        { revalidate: false }
      );
      return;
    }

    await mutate();
    await mutateUser({ ...userInfo, viewerHasBlocked: false }, { revalidate: false });
  };

  if (hasLoadFailure) {
    if (isNotFoundError(error)) {
      return null;
    }

    return (
      <PageRequestError
        error={error}
        onRetry={() => {
          void mutateUser();
        }}
      />
    );
  }

  return isLoading ? (
    <LoadingPlaceholder className="h-dvh w-full" size={6} />
  ) : (
    <>
      <Helmet>
        <title>{userInfo?.nickname || userInfo?.username || t('helmet.loading')}</title>
        <meta name="description" content={userInfo?.description || t('helmet.defaultDesc')} />
        <link
          rel="alternate"
          type="application/rss+xml"
          title={`${userInfo?.nickname || userInfo?.username} RSS`}
          href={`${API_URL}/rss/${username}`}
        />
      </Helmet>

      <ContainerWithSideBar
        sidebar={<UserSidebarLinks username={username} appLabel={t('downloadApp')} />}
        sidebarHeader={
          <div className="flex items-center gap-2 p-3 text-lg font-semibold">
            <div className="flex items-center gap-2">
              <Stars className="size-5" />
              {t('sideBarTitle')}
            </div>
          </div>
        }
      >
        <NavBar
          title={
            <>
              <UserAvatar
                avatar={userInfo?.avatar}
                className="bg-background size-6 shrink-0 border sm:block"
              />
              <span className="inline-flex min-w-0 items-center gap-1">
                <span className="truncate">{userInfo?.nickname || userInfo?.username}</span>
                {userInfo?.isBot ? (
                  <BotIcon
                    official={userInfo.botOfficial}
                    onClick={() => setBotExplainerOpen(true)}
                  />
                ) : (
                  userInfo?.certified && <VerifiedIcon className="text-theme size-4 shrink-0" />
                )}
              </span>
            </>
          }
          onNavClick={refreshData}
        >
          {isLoading ||
            (isValidating && (
              <RefreshCw className="text-primary ml-auto size-4 animate-spin duration-300" />
            ))}
        </NavBar>
        <div className="pb-4">
          <div className="relative aspect-[3] max-h-80 w-full overflow-hidden">
            <RemoteImage
              className="h-full w-full object-cover"
              src={userInfo?.cover || defaultCover}
              alt=""
            />
          </div>
          <div className="mx-4 flex h-16 items-center">
            {/* 主页顶部头像展示，shadcn Avatar 不支持 size 属性，直接用 className 控制尺寸 */}
            <UserAvatar
              avatar={userInfo?.avatar}
              className="bg-background size-20 shrink-0 translate-y-[-50%] border-[4px] sm:block"
              fallbackClassName="bg-muted/80"
            />
            {currentProfile?.id && userInfo?.id && currentProfile.id !== userInfo.id && (
              <div className="ml-auto flex items-center gap-1">
                {userInfo.isBot &&
                  userInfo.bot?.status === 'active' &&
                  !userInfo.bot?.adminDisabled &&
                  !userInfo.viewerHasBlocked && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          disabled={subscribing}
                          aria-label={
                            userInfo.bot?.viewerHasSubscribed
                              ? tBot('subscribed')
                              : tBot('subscribe')
                          }
                          aria-pressed={userInfo.bot?.viewerHasSubscribed === true}
                          onClick={() => void handleToggleBotSubscribe()}
                          className={cn(
                            'size-8 cursor-pointer',
                            userInfo.bot?.viewerHasSubscribed
                              ? 'bg-theme/10 text-theme hover:bg-theme/20 hover:text-theme'
                              : 'text-muted-foreground hover:text-foreground'
                          )}
                        >
                          {subscribing ? (
                            <Loader className="size-4 animate-spin" />
                          ) : (
                            <Rss className="size-4" />
                          )}
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent sideOffset={4}>
                        {userInfo.bot?.viewerHasSubscribed ? tBot('subscribed') : tBot('subscribe')}
                      </TooltipContent>
                    </Tooltip>
                  )}
                <UserBlockMenu
                  blocked={userInfo.viewerHasBlocked === true}
                  targetDisplayName={userInfo.nickname || userInfo.username}
                  targetUserId={userInfo.id}
                  onChanged={handleBlockChanged}
                />
              </div>
            )}
          </div>
          <div className="mx-4 flex flex-col gap-1">
            <div className="inline-flex items-center gap-1.5 text-2xl font-semibold">
              {userInfo?.nickname || userInfo?.username}
              {userInfo?.isBot ? (
                <BotIcon
                  official={userInfo.botOfficial}
                  className="size-5"
                  onClick={() => setBotExplainerOpen(true)}
                />
              ) : (
                userInfo?.certified && <VerifiedIcon className="text-theme size-5 shrink-0" />
              )}
            </div>
            <div className="text-info text-base">@{userInfo?.username}</div>
            {userInfo?.isBot && userInfo.bot?.owner?.username && (
              <div className="pt-0.5">
                <BotOwnerLink owner={userInfo.bot.owner} />
              </div>
            )}
            <div className="text-base">
              <div className="aTagStyle break-words whitespace-pre-line">
                <Linkify>{(userInfo?.description as any) || t('noDescription')}</Linkify>
              </div>
            </div>
            <div className="text-info text-base">
              {`${t('registerTime')}${moment(userInfo?.createdAt).local().format('YYYY/MM/DD HH:mm:ss')}`}
            </div>
          </div>
        </div>

        <div className="bg-background flex w-full items-center gap-2 px-2 py-4 text-lg font-semibold">
          <Globe2 className="ml-2 size-6" />
          {t('publicNotes')}
        </div>

        {userInfo ? (
          userInfo.viewerHasBlocked ? (
            <BlockedUserNotesState />
          ) : (
            <RoteList data={data} loadMore={loadMore} mutate={mutate} />
          )
        ) : null}

        {userInfo?.isBot && (
          <BotExplainerDialog
            open={botExplainerOpen}
            onOpenChange={setBotExplainerOpen}
            bot={{
              nickname: userInfo.nickname,
              username: userInfo.username,
              avatar: userInfo.avatar,
              official: userInfo.botOfficial,
              owner: userInfo.bot?.owner,
            }}
          />
        )}
      </ContainerWithSideBar>
    </>
  );
}

export default UserPage;
