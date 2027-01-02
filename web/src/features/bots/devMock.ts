import type { OpenKey, OpenKeyUsageLog, Profile, Rote } from '@/types/main';
import type { EffectivePermissionsResponse } from '@/types/permissions';
import type {
  BotStatus,
  BotVisibility,
  DiscoverableBotItem,
  ManagedBotItem,
  OwnedBotsResponse,
  SubscribedBotItem,
  SubscribedBotsResponse,
} from './types';

export type BotMockScenario = 'off' | 'digest' | 'few' | 'allRead' | 'empty' | 'free';

const STORAGE_KEY = 'rote.dev.botMockScenario';
const VALID_SCENARIOS: BotMockScenario[] = ['off', 'digest', 'few', 'allRead', 'empty', 'free'];

function makeAvatarSvg(label: string, bg: string, fg = '#ffffff') {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" rx="24" fill="${bg}"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="${fg}" font-family="-apple-system,BlinkMacSystemFont,sans-serif" font-size="38" font-weight="700">${label}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const MOCK_OWNER_AVATARS: Record<
  string,
  { nickname: string; avatar: string; description: string; certified?: boolean }
> = {
  rabithua: {
    nickname: 'Rabithua',
    avatar: makeAvatarSvg('R', '#111827'),
    description: '普通真人账号主页保持完全干净，不显示任何订阅/关注按钮。',
    certified: true,
  },
  lin_ui: {
    nickname: 'Lin',
    avatar: makeAvatarSvg('L', '#2563eb'),
    description: '关注界面细节与字体排印，维护「设计日报」等站内 Bot。',
  },
  curator: {
    nickname: 'Curator',
    avatar: makeAvatarSvg('C', '#7c3aed'),
    description: '整理科技史、长文与日常阅读笔记。',
  },
  maker_hub: {
    nickname: 'MakerHub',
    avatar: makeAvatarSvg('M', '#db2777'),
    description: '独立开发工具与产品动态观察者。',
  },
};

function resolveMockOwner(owner: { username: string; nickname: string }) {
  return {
    username: owner.username,
    nickname: owner.nickname,
    avatar:
      MOCK_OWNER_AVATARS[owner.username]?.avatar ??
      makeAvatarSvg(owner.nickname.slice(0, 1).toUpperCase(), '#334155'),
  };
}

interface MockBotSeed {
  botId: string;
  username: string;
  nickname: string;
  avatar: string;
  description: string;
  official: boolean;
  visibility: BotVisibility;
  status: BotStatus;
  adminDisabled?: boolean;
  semanticIndexEnabled: boolean;
  owner: { username: string; nickname: string };
  ownedByViewer: boolean;
  notes: Array<{ id: string; content: string; tags: string[]; minutesAgo: number }>;
}

const MOCK_BOT_SEEDS: MockBotSeed[] = [
  {
    botId: 'mock-bot-biaobiao',
    username: 'biaobiao',
    nickname: '表表',
    avatar: makeAvatarSvg('表', '#07c160'),
    description: '你的日常信息整理小助手：早报、天气变化、日程提醒与灵感速递。',
    official: true,
    visibility: 'public',
    status: 'active',
    semanticIndexEnabled: false,
    owner: { username: 'rabithua', nickname: 'Rabithua' },
    ownedByViewer: true,
    notes: [
      {
        id: 'mock-note-biaobiao-1',
        content: '☀️ 早安简报：今天晴转多云 16°C–24°C，空气质量优。晚间有轻风，适合散步。',
        tags: ['早报', '天气'],
        minutesAgo: 8,
      },
      {
        id: 'mock-note-biaobiao-2',
        content: '📌 今日关注：已同步 3 条订阅源更新，其中 Hacker News 与设计灵感各有一条精选。',
        tags: ['摘要'],
        minutesAgo: 140,
      },
    ],
  },
  {
    botId: 'mock-bot-hn',
    username: 'hn_digest',
    nickname: 'HN 精选',
    avatar: makeAvatarSvg('HN', '#f97316'),
    description: '每小时筛选 Hacker News 高分技术讨论与独立项目发布，附中文要点提炼。',
    official: true,
    visibility: 'public',
    status: 'active',
    semanticIndexEnabled: true,
    owner: { username: 'rabithua', nickname: 'Rabithua' },
    ownedByViewer: true,
    notes: [
      {
        id: 'mock-note-hn-1',
        content:
          '🔥 Show HN: Local-first SQLite sync engine with CRDT snapshots (612 pts)\n核心亮点：单文件增量同步、支持离线冲突自动合并，零中心化状态依赖。',
        tags: ['HN', 'LocalFirst'],
        minutesAgo: 18,
      },
      {
        id: 'mock-note-hn-2',
        content:
          '⚡ Swift 6.2 并发模型实战总结 (428 pts)\n重点讨论了默认 MainActor 隔离下的测试隔离与性能开销权衡。',
        tags: ['HN', 'Swift'],
        minutesAgo: 210,
      },
    ],
  },
  {
    botId: 'mock-bot-design',
    username: 'design_daily',
    nickname: '设计日报',
    avatar: makeAvatarSvg('设', '#6366f1'),
    description: '每日精选界面交互细节、字体排印与独立 App 设计拆解。',
    official: false,
    visibility: 'public',
    status: 'active',
    semanticIndexEnabled: false,
    owner: { username: 'lin_ui', nickname: 'Lin' },
    ownedByViewer: false,
    notes: [
      {
        id: 'mock-note-design-1',
        content:
          '🎨 Liquid Glass 顶栏胶囊拆分观察：将高频动作与浏览容器分离成独立胶囊，既减少误触也让滚动边界更清晰。',
        tags: ['UI', 'iOS26'],
        minutesAgo: 32,
      },
    ],
  },
  {
    botId: 'mock-bot-arxiv',
    username: 'arxiv_radar',
    nickname: '论文雷达',
    avatar: makeAvatarSvg('论', '#0ea5e9'),
    description: '追踪 AI Agent、人机交互与信息检索方向最新 arXiv 预印本。',
    official: false,
    visibility: 'public',
    status: 'active',
    semanticIndexEnabled: false,
    owner: { username: 'rabithua', nickname: 'Rabithua' },
    ownedByViewer: true,
    notes: [
      {
        id: 'mock-note-arxiv-1',
        content:
          '📄 arXiv 今日推荐：Adaptive Attention Caching for Long-Horizon Reading Feeds\n提出按阅读会话锁定排序以显著降低信息流切换认知负担。',
        tags: ['AI', 'Paper'],
        minutesAgo: 55,
      },
    ],
  },
  {
    botId: 'mock-bot-history',
    username: 'history_today',
    nickname: '历史今天',
    avatar: makeAvatarSvg('史', '#8b5cf6'),
    description: '每天一条科技史、建筑史与设计史上的今天。',
    official: false,
    visibility: 'public',
    status: 'active',
    semanticIndexEnabled: false,
    owner: { username: 'curator', nickname: 'Curator' },
    ownedByViewer: false,
    notes: [
      {
        id: 'mock-note-history-1',
        content:
          '🕰️ 科技史上的今天：初代 RSS 0.90 规范发布，开启了个人自主订阅互联网信息流的新范式。',
        tags: ['历史', 'RSS'],
        minutesAgo: 420,
      },
    ],
  },
  {
    botId: 'mock-bot-indie',
    username: 'indie_maker',
    nickname: '独立开发',
    avatar: makeAvatarSvg('独', '#ec4899'),
    description: '聚合独立开发者周报、更新日志与产品冷启动复盘。',
    official: false,
    visibility: 'public',
    status: 'active',
    semanticIndexEnabled: false,
    owner: { username: 'maker_hub', nickname: 'MakerHub' },
    ownedByViewer: false,
    notes: [
      {
        id: 'mock-note-indie-1',
        content:
          '🚀 本周独立产品合集：3 个主打安静阅读体验的极简 RSS 与笔记工具更新了原生 iOS 端。',
        tags: ['Indie', 'Product'],
        minutesAgo: 620,
      },
    ],
  },
  {
    botId: 'mock-bot-status',
    username: 'status_watch',
    nickname: '服务监控',
    avatar: makeAvatarSvg('警', '#14b8a6'),
    description: 'Rote 与关联自建服务健康检查、证书到期提醒与异常播报。',
    official: false,
    visibility: 'unlisted',
    status: 'active',
    semanticIndexEnabled: false,
    owner: { username: 'rabithua', nickname: 'Rabithua' },
    ownedByViewer: true,
    notes: [
      {
        id: 'mock-note-status-1',
        content: '✅ 全节点巡检通过：API P95 延迟 42ms，对象存储写入正常，SSL 证书剩余 68 天。',
        tags: ['监控', 'Ops'],
        minutesAgo: 880,
      },
    ],
  },
  {
    botId: 'mock-bot-swift',
    username: 'swift_radar',
    nickname: 'Swift 速递',
    avatar: makeAvatarSvg('Sw', '#ef4444'),
    description: 'Swift Evolution 提案进展、SwiftUI 新特性与 Xcode 实机调试技巧。',
    official: true,
    visibility: 'public',
    status: 'active',
    semanticIndexEnabled: false,
    owner: { username: 'rabithua', nickname: 'Rabithua' },
    ownedByViewer: false,
    notes: [
      {
        id: 'mock-note-swift-1',
        content:
          '🛠️ SwiftUI 工具栏最佳实践：使用 ToolbarSpacer(.fixed) 分离主标题与功能胶囊，避免拥挤。',
        tags: ['SwiftUI', 'iOS'],
        minutesAgo: 120,
      },
    ],
  },
  {
    botId: 'mock-bot-weekly',
    username: 'weekly_read',
    nickname: '周末深读',
    avatar: makeAvatarSvg('读', '#0f766e'),
    description: '每周精选 3 篇长文：技术架构、产品思考与独立出版物摘录。',
    official: false,
    visibility: 'public',
    status: 'active',
    semanticIndexEnabled: false,
    owner: { username: 'curator', nickname: 'Curator' },
    ownedByViewer: false,
    notes: [
      {
        id: 'mock-note-weekly-1',
        content: '📚 本周长文推荐：《为什么慢节奏信息流更适合深度思考》—— 附核心摘录与讨论链接。',
        tags: ['长文', '阅读'],
        minutesAgo: 190,
      },
    ],
  },
  {
    botId: 'mock-bot-product',
    username: 'product_radar',
    nickname: '产品雷达',
    avatar: makeAvatarSvg('品', '#d97706'),
    description: '关注小而美工具软件发布、开源新品与桌面端效率插件。',
    official: false,
    visibility: 'public',
    status: 'active',
    semanticIndexEnabled: false,
    owner: { username: 'maker_hub', nickname: 'MakerHub' },
    ownedByViewer: false,
    notes: [
      {
        id: 'mock-note-product-1',
        content: '✨ 新发现：一款本地优先的菜单栏 RSS 捕获小工具，支持直接推送到 Rote OpenKey。',
        tags: ['工具', '效率'],
        minutesAgo: 310,
      },
    ],
  },
  {
    botId: 'mock-bot-private',
    username: 'my_private_sync',
    nickname: '私有同步 Bot',
    avatar: makeAvatarSvg('私', '#64748b'),
    description: '仅自己可见的私有自动化接收端，用于同步账单提醒与备忘录。',
    official: false,
    visibility: 'owner_only',
    status: 'active',
    semanticIndexEnabled: false,
    owner: { username: 'rabithua', nickname: 'Rabithua' },
    ownedByViewer: true,
    notes: [
      {
        id: 'mock-note-private-1',
        content: '🔒 本月云服务账单已归档，合计 ¥48.00，较上月下降 12%。',
        tags: ['私有', '账单'],
        minutesAgo: 260,
      },
    ],
  },
];

interface MockRuntimeState {
  scenario: BotMockScenario;
  bots: MockBotSeed[];
  subscribedIds: Set<string>;
  unreadIds: Set<string>;
  readCursors: Record<string, string | null>;
  openKeysByBotId: Record<string, OpenKey[]>;
}

let runtimeState: MockRuntimeState | null = null;

function minutesAgoIso(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

function buildInitialState(scenario: BotMockScenario): MockRuntimeState {
  const bots = MOCK_BOT_SEEDS.map((b) => ({ ...b, notes: [...b.notes] }));
  const subscribedIds = new Set<string>();
  const unreadIds = new Set<string>();
  const readCursors: Record<string, string | null> = {};
  const openKeysByBotId: Record<string, OpenKey[]> = {};

  for (const [botIndex, bot] of bots.entries()) {
    const createdAt = minutesAgoIso(60 * 24 * 10);
    openKeysByBotId[bot.botId] = [
      {
        id: `rk_mock_${bot.username}_01`,
        userid: bot.botId,
        permissions: ['SENDROTE', 'GETROTE', 'EDITROTE', 'DELETEROTE', 'UPLOADATTACHMENT'],
        usageCount: 128 - botIndex * 9,
        lastUsedAt: bot.notes[0] ? minutesAgoIso(bot.notes[0].minutesAgo) : minutesAgoIso(95),
        createdAt,
        updatedAt: createdAt,
      },
    ];
  }

  if (scenario === 'digest' || scenario === 'free') {
    bots.slice(0, 7).forEach((b, idx) => {
      subscribedIds.add(b.botId);
      if (idx < 4) {
        unreadIds.add(b.botId);
        readCursors[b.botId] = null;
      } else {
        readCursors[b.botId] = minutesAgoIso(b.notes[0]?.minutesAgo ?? 60);
      }
    });
  } else if (scenario === 'few') {
    bots.slice(0, 4).forEach((b, idx) => {
      subscribedIds.add(b.botId);
      if (idx < 3) {
        unreadIds.add(b.botId);
        readCursors[b.botId] = null;
      } else {
        readCursors[b.botId] = minutesAgoIso(b.notes[0]?.minutesAgo ?? 60);
      }
    });
  } else if (scenario === 'allRead') {
    bots.slice(0, 7).forEach((b) => {
      subscribedIds.add(b.botId);
      readCursors[b.botId] = minutesAgoIso(b.notes[0]?.minutesAgo ?? 60);
    });
  }

  return {
    scenario,
    bots,
    subscribedIds,
    unreadIds,
    readCursors,
    openKeysByBotId,
  };
}

export function getBotMockScenario(): BotMockScenario {
  if (!import.meta.env.DEV || typeof window === 'undefined') return 'off';
  const param = new URLSearchParams(window.location.search).get(
    'botMock'
  ) as BotMockScenario | null;
  if (param && VALID_SCENARIOS.includes(param)) {
    if (param === 'off') {
      window.sessionStorage.removeItem(STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(STORAGE_KEY, param);
    }
    return param;
  }
  const stored = window.sessionStorage.getItem(STORAGE_KEY) as BotMockScenario | null;
  if (stored && VALID_SCENARIOS.includes(stored)) {
    return stored;
  }
  return 'off';
}

export function isBotMockEnabled(): boolean {
  return getBotMockScenario() !== 'off';
}

export function setBotMockScenario(scenario: BotMockScenario): void {
  if (!import.meta.env.DEV || typeof window === 'undefined') return;
  if (scenario === 'off') {
    window.sessionStorage.removeItem(STORAGE_KEY);
    runtimeState = null;
    return;
  }
  window.sessionStorage.setItem(STORAGE_KEY, scenario);
  runtimeState = buildInitialState(scenario);
}

export function resetBotMockState(scenario?: BotMockScenario): void {
  const target = scenario ?? getBotMockScenario();
  if (target === 'off') {
    runtimeState = null;
    return;
  }
  runtimeState = buildInitialState(target);
}

function ensureState(forcedScenario?: BotMockScenario): MockRuntimeState {
  const scenario = forcedScenario ?? getBotMockScenario();
  const effective: BotMockScenario = scenario === 'off' ? 'digest' : scenario;
  if (!runtimeState || runtimeState.scenario !== effective) {
    runtimeState = buildInitialState(effective);
  }
  return runtimeState;
}

function botSeedToRotes(bot: MockBotSeed): Rote[] {
  return bot.notes.map((n) => {
    const iso = minutesAgoIso(n.minutesAgo);
    return {
      id: n.id,
      title: '',
      tags: n.tags,
      content: n.content,
      state: 'public',
      archived: false,
      authorid: bot.botId,
      pin: false,
      editor: 'normal',
      createdAt: iso,
      updatedAt: iso,
      author: {
        username: bot.username,
        nickname: bot.nickname,
        avatar: bot.avatar,
        certified: false,
        isBot: true,
        botOfficial: bot.official,
      },
      attachments: [],
      reactions: [],
      linkPreviews: [],
    };
  });
}

export function mockFetchSubscribedBots(forcedScenario?: BotMockScenario): SubscribedBotsResponse {
  const state = ensureState(forcedScenario);
  const items: SubscribedBotItem[] = state.bots
    .filter((b) => state.subscribedIds.has(b.botId) && b.status === 'active')
    .map((b) => {
      const latestNoteAt = b.notes[0] ? minutesAgoIso(b.notes[0].minutesAgo) : null;
      const hasUnread = state.unreadIds.has(b.botId);
      return {
        botId: b.botId,
        username: b.username,
        nickname: b.nickname,
        avatar: b.avatar,
        description: b.description,
        official: b.official,
        visibility: b.visibility,
        latestNoteAt,
        lastReadAt: state.readCursors[b.botId] ?? null,
        hasUnread,
        subscribedAt: minutesAgoIso(1440),
      };
    })
    .sort((a, b) => {
      if (a.hasUnread !== b.hasUnread) return a.hasUnread ? -1 : 1;
      return (b.latestNoteAt ?? '').localeCompare(a.latestNoteAt ?? '');
    });

  return {
    items,
    unreadBotCount: items.filter((i) => i.hasUnread).length,
    totalSubscribedCount: items.length,
  };
}

export function mockSubscribeToBot(botId: string) {
  const state = ensureState();
  state.subscribedIds.add(botId);
  return { subscribed: true, botId };
}

export function mockUnsubscribeFromBot(botId: string) {
  const state = ensureState();
  state.subscribedIds.delete(botId);
  state.unreadIds.delete(botId);
  return { subscribed: false, botId };
}

export function mockMarkBotAsRead(botId: string, readUpTo?: string | null) {
  const state = ensureState();
  state.unreadIds.delete(botId);
  state.readCursors[botId] = readUpTo ?? new Date().toISOString();
}

export function mockMarkBotsAsReadBatch(botIds: string[]) {
  const state = ensureState();
  const now = new Date().toISOString();
  botIds.forEach((id) => {
    state.unreadIds.delete(id);
    state.readCursors[id] = now;
  });
}

export function mockFetchDiscoverableBots(forcedScenario?: BotMockScenario): DiscoverableBotItem[] {
  const state = ensureState(forcedScenario);
  return state.bots
    .filter((b) => b.visibility === 'public' && b.status === 'active')
    .map((b) => ({
      botId: b.botId,
      username: b.username,
      nickname: b.nickname,
      avatar: b.avatar,
      description: b.description,
      official: b.official,
      visibility: b.visibility,
      owner: resolveMockOwner(b.owner),
      latestNoteAt: b.notes[0] ? minutesAgoIso(b.notes[0].minutesAgo) : null,
      viewerHasSubscribed: state.subscribedIds.has(b.botId),
    }));
}

export function mockFetchUnreadDigestRotes(botIds?: string[]): Rote[] {
  const state = ensureState();
  const unreadTargets = state.bots.filter(
    (b) => state.subscribedIds.has(b.botId) && state.unreadIds.has(b.botId)
  );
  const targets =
    botIds && botIds.length > 0
      ? state.bots.filter((b) => botIds.includes(b.botId))
      : unreadTargets.length > 0
        ? unreadTargets
        : state.bots.filter((b) => state.subscribedIds.has(b.botId));
  return targets
    .flatMap((b) => botSeedToRotes(b))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function mockFetchBotPublicRotes(username: string): Rote[] | null {
  const state = ensureState();
  if (username in MOCK_OWNER_AVATARS) {
    return getMockHumanExploreRotes().filter((r) => r.author.username === username);
  }
  const bot = state.bots.find((b) => b.username === username);
  if (!bot) return null;
  return botSeedToRotes(bot);
}

export function getMockViewerProfile(): Profile {
  const now = minutesAgoIso(60 * 24 * 300);
  return {
    id: 'mock-human-rabithua',
    email: 'rabithua@rote.ink',
    username: 'rabithua',
    nickname: 'Rabithua',
    avatar: makeAvatarSvg('R', '#111827'),
    cover: '',
    description: '普通真人账号主页保持完全干净，不显示任何订阅/关注按钮。',
    role: 'super_admin',
    createdAt: now,
    updatedAt: minutesAgoIso(30),
    certified: true,
    isBot: false,
  };
}

export function getMockSiteStatusResponse() {
  return {
    code: 0,
    message: 'ok',
    data: {
      isInitialized: true,
      databaseConnected: true,
      site: {
        name: 'Rote',
        description: 'Rote — Your personal note garden',
        url: window.location.origin,
        defaultLanguage: 'zh',
        announcement: {
          enabled: true,
          content: '公告：探索页现已支持订阅站内 Bot 信息源，切到 Bot 视图时公告自动隐藏。',
        },
      },
      system: { version: 'dev', lastMigration: '0049_managed_bots' },
      notification: { vapidPublicKey: null },
      storage: { r2Configured: false, urlPrefix: '' },
      ui: { allowRegistration: true, allowUploadFile: true, maxVideoUploadSizeMB: 50 },
      bots: { enabled: true },
      frontendConfig: {
        preReactions: ['👍', '❤️', '🎉', '👀'],
        anonymousPreReactions: ['👍', '❤️'],
        allowCustomReactions: true,
        permissionKeys: [
          'SENDROTE',
          'GETROTE',
          'EDITROTE',
          'DELETEROTE',
          'SHAREROTE',
          'SENDARTICLE',
          'GETARTICLE',
          'EDITARTICLE',
          'UPLOADATTACHMENT',
          'UPLOADVIDEO',
          'DELETEATTACHMENT',
          'ADDREACTION',
          'DELETEREACTION',
          'EDITPROFILE',
          'GETTAGS',
          'GETSTATISTICS',
          'GETSETTINGS',
          'EDITSETTINGS',
        ],
        roteMaxLetter: 20000,
        roteContentExpandedLetter: 500,
        safeRoutes: ['/', '/explore', '/home'],
      },
      timestamp: new Date().toISOString(),
    },
  };
}

export function getMockPermissionsResponse(): EffectivePermissionsResponse {
  const allow = { allowed: true, source: 'role_default' as const, role: 'super_admin' };
  return {
    role: 'super_admin',
    capabilities: {
      'attachment.upload': allow,
      'attachment.video.upload': allow,
      'ai.chat': allow,
      'resource.storage.unlimited': allow,
    },
  };
}

export function mockFetchBotProfile(username: string): Profile | null {
  const state = ensureState();
  if (username === 'rabithua') {
    return getMockViewerProfile();
  }
  const humanOwner = MOCK_OWNER_AVATARS[username];
  if (humanOwner) {
    return {
      id: `mock-human-${username}`,
      email: null,
      username,
      nickname: humanOwner.nickname,
      avatar: humanOwner.avatar,
      cover: '',
      description: humanOwner.description,
      createdAt: minutesAgoIso(60 * 24 * 240),
      updatedAt: minutesAgoIso(60),
      certified: Boolean(humanOwner.certified),
      isBot: false,
    };
  }
  const bot = state.bots.find((b) => b.username === username);
  if (!bot) return null;
  return {
    id: bot.botId,
    email: null,
    username: bot.username,
    nickname: bot.nickname,
    avatar: bot.avatar,
    cover: '',
    description: bot.description,
    createdAt: minutesAgoIso(60 * 24 * 120),
    updatedAt: minutesAgoIso(60),
    certified: false,
    isBot: true,
    botOfficial: bot.official,
    bot: {
      visibility: bot.visibility,
      status: bot.status,
      adminDisabled: Boolean(bot.adminDisabled),
      official: bot.official,
      owner: resolveMockOwner(bot.owner),
      viewerHasSubscribed: state.subscribedIds.has(bot.botId),
    },
  };
}

export function mockFetchOwnedBots(forcedScenario?: BotMockScenario): OwnedBotsResponse {
  const state = ensureState(forcedScenario);
  const owned = state.bots.filter((b) => b.ownedByViewer);
  const items: ManagedBotItem[] = owned.map((b) => ({
    botId: b.botId,
    username: b.username,
    nickname: b.nickname,
    avatar: b.avatar,
    cover: null,
    description: b.description,
    visibility: b.visibility,
    status: b.status,
    adminDisabled: Boolean(b.adminDisabled),
    official: b.official,
    semanticIndexEnabled: b.semanticIndexEnabled,
    latestNoteAt: b.notes[0] ? minutesAgoIso(b.notes[0].minutesAgo) : null,
    openKeyCount: (state.openKeysByBotId[b.botId] ?? []).length,
    createdAt: minutesAgoIso(60 * 24 * 90),
    updatedAt: minutesAgoIso(60),
  }));
  const isFree = state.scenario === 'free';
  return {
    items,
    canCreate: !isFree,
    limit: isFree ? 0 : 10,
    usedCount: items.length,
  };
}

export function mockCreateManagedBot(payload: {
  username: string;
  nickname: string;
  description?: string | null;
  avatar?: string | null;
  avatarAttachmentId?: string | null;
  visibility?: BotVisibility;
}): { bot: ManagedBotItem; openKey: OpenKey } {
  const state = ensureState();
  const botId = `mock-bot-${Date.now()}`;
  const label = (payload.nickname || payload.username).slice(0, 1).toUpperCase();
  const seed: MockBotSeed = {
    botId,
    username: payload.username,
    nickname: payload.nickname,
    avatar: payload.avatar || makeAvatarSvg(label, '#07c160'),
    description: payload.description ?? '',
    official: false,
    visibility: payload.visibility ?? 'public',
    status: 'active',
    semanticIndexEnabled: false,
    owner: { username: 'rabithua', nickname: 'Rabithua' },
    ownedByViewer: true,
    notes: [],
  };
  state.bots.unshift(seed);
  const nowIso = new Date().toISOString();
  const openKey: OpenKey = {
    id: `rk_mock_${payload.username}_${Math.floor(Math.random() * 900 + 100)}`,
    userid: botId,
    permissions: ['SENDROTE', 'GETROTE', 'EDITROTE', 'DELETEROTE', 'UPLOADATTACHMENT'],
    usageCount: 0,
    lastUsedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  state.openKeysByBotId[botId] = [openKey];
  state.subscribedIds.add(botId);

  return {
    bot: {
      botId,
      username: seed.username,
      nickname: seed.nickname,
      avatar: seed.avatar,
      cover: null,
      description: seed.description,
      visibility: seed.visibility,
      status: seed.status,
      adminDisabled: false,
      official: seed.official,
      semanticIndexEnabled: seed.semanticIndexEnabled,
      latestNoteAt: null,
      openKeyCount: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    openKey,
  };
}

export function mockUpdateManagedBot(
  botId: string,
  payload: {
    username?: string;
    nickname?: string | null;
    description?: string | null;
    avatar?: string | null;
    avatarAttachmentId?: string | null;
    visibility?: BotVisibility;
    status?: BotStatus;
    adminDisabled?: boolean;
    official?: boolean;
    semanticIndexEnabled?: boolean;
  }
): ManagedBotItem {
  const state = ensureState();
  const bot = state.bots.find((b) => b.botId === botId);
  if (!bot) throw new Error('Mock Bot not found');
  if (payload.username !== undefined) bot.username = payload.username;
  if (payload.nickname !== undefined && payload.nickname !== null) bot.nickname = payload.nickname;
  if (payload.description !== undefined) bot.description = payload.description ?? '';
  if (payload.avatar !== undefined) {
    bot.avatar =
      payload.avatar || makeAvatarSvg((bot.nickname || bot.username).slice(0, 1), '#07c160');
  }
  if (payload.visibility !== undefined) bot.visibility = payload.visibility;
  if (payload.status !== undefined) bot.status = payload.status;
  if (payload.adminDisabled !== undefined) bot.adminDisabled = payload.adminDisabled;
  if (payload.official !== undefined) bot.official = payload.official;
  if (payload.semanticIndexEnabled !== undefined) {
    bot.semanticIndexEnabled = payload.semanticIndexEnabled;
  }

  return {
    botId: bot.botId,
    username: bot.username,
    nickname: bot.nickname,
    avatar: bot.avatar,
    cover: null,
    description: bot.description,
    visibility: bot.visibility,
    status: bot.status,
    adminDisabled: Boolean(bot.adminDisabled),
    official: bot.official,
    semanticIndexEnabled: bot.semanticIndexEnabled,
    latestNoteAt: bot.notes[0] ? minutesAgoIso(bot.notes[0].minutesAgo) : null,
    openKeyCount: (state.openKeysByBotId[bot.botId] ?? []).length,
    createdAt: minutesAgoIso(60 * 24 * 90),
    updatedAt: new Date().toISOString(),
  };
}

export function mockDeleteManagedBot(botId: string) {
  const state = ensureState();
  state.bots = state.bots.filter((b) => b.botId !== botId);
  state.subscribedIds.delete(botId);
  state.unreadIds.delete(botId);
  delete state.openKeysByBotId[botId];
}

export function mockFetchBotOpenKeys(botId: string): OpenKey[] {
  const state = ensureState();
  return [...(state.openKeysByBotId[botId] ?? [])];
}

export function mockCreateBotOpenKey(botId: string, permissions?: string[]): OpenKey {
  const state = ensureState();
  const nowIso = new Date().toISOString();
  const key: OpenKey = {
    id: `rk_mock_${Date.now().toString(36)}`,
    userid: botId,
    permissions:
      permissions && permissions.length > 0
        ? [...permissions]
        : ['SENDROTE', 'GETROTE', 'EDITROTE', 'DELETEROTE', 'UPLOADATTACHMENT'],
    usageCount: 0,
    lastUsedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  state.openKeysByBotId[botId] = [key, ...(state.openKeysByBotId[botId] ?? [])];
  return key;
}

export function mockUpdateBotOpenKey(botId: string, keyId: string, permissions: string[]): OpenKey {
  const state = ensureState();
  const list = state.openKeysByBotId[botId] ?? [];
  const target = list.find((k) => k.id === keyId);
  if (!target) {
    throw new Error('Mock OpenKey not found');
  }
  const updated: OpenKey = {
    ...target,
    permissions: [...permissions],
    updatedAt: new Date().toISOString(),
  };
  state.openKeysByBotId[botId] = list.map((k) => (k.id === keyId ? updated : k));
  return updated;
}

export function mockFetchBotOpenKeyLogs(
  botId: string,
  keyId: string,
  limit = 20,
  skip = 0
): OpenKeyUsageLog[] {
  const state = ensureState();
  const key = (state.openKeysByBotId[botId] ?? []).find((k) => k.id === keyId);
  if (!key || (key.usageCount ?? 0) === 0) return [];
  const sampleLogs: OpenKeyUsageLog[] = [
    {
      id: `${keyId}-log-1`,
      openKeyId: keyId,
      endpoint: '/v2/api/openkey/notes/create',
      method: 'POST',
      clientIp: '100.64.0.12',
      userAgent: 'RoteBotWorker/1.0',
      statusCode: 201,
      responseTime: 46,
      errorMessage: null,
      createdAt: minutesAgoIso(8),
    },
    {
      id: `${keyId}-log-2`,
      openKeyId: keyId,
      endpoint: '/v2/api/openkey/attachments/upload',
      method: 'POST',
      clientIp: '100.64.0.12',
      userAgent: 'RoteBotWorker/1.0',
      statusCode: 200,
      responseTime: 184,
      errorMessage: null,
      createdAt: minutesAgoIso(42),
    },
    {
      id: `${keyId}-log-3`,
      openKeyId: keyId,
      endpoint: '/v2/api/openkey/notes',
      method: 'GET',
      clientIp: '100.64.0.12',
      userAgent: 'RoteBotWorker/1.0',
      statusCode: 200,
      responseTime: 29,
      errorMessage: null,
      createdAt: minutesAgoIso(140),
    },
    {
      id: `${keyId}-log-4`,
      openKeyId: keyId,
      endpoint: '/v2/api/openkey/notes/create',
      method: 'POST',
      clientIp: '100.64.0.12',
      userAgent: 'RoteBotWorker/1.0',
      statusCode: 403,
      responseTime: 14,
      errorMessage: 'Insufficient permissions',
      createdAt: minutesAgoIso(320),
    },
  ];
  return sampleLogs.slice(skip, skip + limit);
}

export function mockDeleteBotOpenKey(botId: string, keyId: string) {
  const state = ensureState();
  state.openKeysByBotId[botId] = (state.openKeysByBotId[botId] ?? []).filter((k) => k.id !== keyId);
}

export function getMockHumanExploreRotes(): Rote[] {
  return [
    {
      id: 'mock-human-1',
      title: '',
      tags: ['随笔', '设计'],
      content:
        '周末整理完个人工作流，把日常看的新闻和论文源都拆成独立 Bot 订阅，探索广场瞬间清净了许多。',
      state: 'public',
      archived: false,
      authorid: 'mock-human-rabithua',
      pin: false,
      editor: 'normal',
      createdAt: minutesAgoIso(14),
      updatedAt: minutesAgoIso(14),
      author: {
        username: 'rabithua',
        nickname: 'Rabithua',
        avatar: makeAvatarSvg('R', '#111827'),
        certified: true,
        isBot: false,
      },
      attachments: [],
      reactions: [],
      linkPreviews: [],
    },
    {
      id: 'mock-human-2',
      title: '',
      tags: ['摄影'],
      content:
        '傍晚的云层透出一点淡金色，顺手拍了一张记在 Rote 里。真人探索流和 Bot 订阅流分开后，刷广场更舒服了。',
      state: 'public',
      archived: false,
      authorid: 'mock-human-lin',
      pin: false,
      editor: 'normal',
      createdAt: minutesAgoIso(65),
      updatedAt: minutesAgoIso(65),
      author: {
        username: 'lin_ui',
        nickname: 'Lin',
        avatar: makeAvatarSvg('L', '#2563eb'),
        certified: false,
        isBot: false,
      },
      attachments: [],
      reactions: [],
      linkPreviews: [],
    },
  ];
}
