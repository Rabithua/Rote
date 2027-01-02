export type Tag = {
  value: string;
  label: string;
};

export type RoteState = 'private' | 'public';

export type Tags = Tag[];

export type TagsAction =
  | { type: 'addOne'; tag: Tag }
  | { type: 'addMore'; tags: Tags }
  | { type: 'deleted'; tag: Tag }
  | { type: 'freshAll'; tags: Tags };

export interface Reaction {
  id: string;
  type: string; // 支持任意 Emoji 或反应类型字符串
  roteid: string;
  userid?: string | null;
  user?: {
    username: string;
    nickname: string | null;
    avatar: string | null;
  };
  visitorId?: string | null;
  visitorInfo?: any; // 存储访客的额外信息（IP、User-Agent等）
  metadata?: any; // 可以存储额外的反应数据
  createdAt: string;
  updatedAt: string;
}

export type Rote = {
  id: string;
  title?: string;
  tags: string[];
  content: string;
  state: RoteState;
  archived: boolean;
  authorid?: string;
  pin: boolean;
  editor?: string;
  createdAt: string;
  updatedAt: string;
  author: {
    username: string;
    nickname: string;
    avatar: string;
    certified?: boolean;
    emailVerified?: boolean;
    isBot?: boolean;
    botOfficial?: boolean;
  };
  attachments: (Attachment | File)[];
  reactions: Reaction[];
  // 直接绑定的文章（一对一关系）
  article?: ArticleSummary | null;
  articleId?: string | null;
  linkPreviews?: LinkPreview[];
};

export type Attachment = {
  id: string;
  url: string;
  compressUrl: string;
  posterUrl?: null | string;
  userid: string;
  roteid: string | null;
  sortIndex: number;
  storage: string;
  details: {
    fieldname?: string;
    originalname?: string;
    encoding?: string;
    mimetype?: string | null;
    mediaKind?: 'image' | 'video' | 'livePhoto';
    width?: number;
    height?: number;
    size?: number;
    bucket?: string;
    key?: string;
    compressKey?: string;
    posterKey?: string;
    pairedVideoKey?: string;
    pairedVideoUrl?: string;
    pairedVideoMimetype?: string | null;
    pairedVideoSize?: number;
    pairedVideoFilename?: string;
    acl?: string;
    contentType?: string;
    contentDisposition?: string | null;
    contentEncoding?: string | null;
    storageClass?: string;
    serverSideEncryption?: string | null;
    metadata?: {
      fieldName?: string;
    };
    location?: string;
    etag?: string;
    versionId?: string;
    mtime?: string;
    hash?: string;
  };
  createdAt: string;
  updatedAt: string;
};

// Media rendering does not require ownership or storage bookkeeping fields.
export type AttachmentMedia = Pick<
  Attachment,
  'id' | 'url' | 'compressUrl' | 'posterUrl' | 'sortIndex' | 'details'
>;

export type Rotes = Rote[];

export type Article = {
  id: string;
  content: string;
  authorId?: string;
  createdAt: string;
  updatedAt: string;
  author?: {
    username: string;
    nickname: string | null;
    avatar: string | null;
    certified?: boolean;
    emailVerified?: boolean;
    isBot?: boolean;
    botOfficial?: boolean;
  };
};

// 笔记中引用的文章摘要（只包含 content，title/summary 由前端解析）
export type ArticleSummary = Pick<Article, 'content' | 'createdAt' | 'updatedAt' | 'authorId'> & {
  id?: string;
};

export type LinkPreview = {
  id: string;
  roteid: string;
  url: string;
  title?: string | null;
  description?: string | null;
  image?: string | null;
  siteName?: string | null;
  contentExcerpt?: string | null;
  score?: number | null;
  createdAt: string;
};

export type RotesAction =
  | { type: 'addOne'; rote: Rote }
  | { type: 'add'; rotes: Rotes }
  | { type: 'freshAll'; rotes: Rotes }
  | { type: 'updateOne'; rote: Rote }
  | { type: 'deleted'; roteid: string[] };

export type Profile =
  | {
      id: string;
      email: string | null;
      username: string;
      nickname: string;
      description: string;
      cover: string;
      avatar: string;
      role?: 'user' | 'admin' | 'moderator' | 'super_admin';
      createdAt: string;
      updatedAt: string;
      certified?: boolean;
      isBot?: boolean;
      botOfficial?: boolean;
      bot?: {
        visibility: 'public' | 'unlisted' | 'owner_only';
        status: 'active' | 'disabled';
        adminDisabled?: boolean;
        official: boolean;
        owner: {
          username: string;
          nickname: string | null;
          avatar?: string | null;
        };
        viewerHasSubscribed?: boolean;
      } | null;
      viewerHasBlocked?: boolean;
      allowExplore?: boolean;
      hasPassword?: boolean;
      // 注意：authProvider 已移除，主登录方式可以通过 passwordhash 和 oauthBindings 推断
      // - 如果有 passwordhash，主登录方式是 'local'
      // - 如果没有 passwordhash 但有 oauthBindings，主登录方式是第一个绑定的提供商
      oauthBindings?: Array<{
        provider: string;
        providerId: string;
        providerUsername?: string | null;
      }>; // 新增：完整的绑定信息数组
    }
  | undefined;

export type BlockedUserSummary = {
  id: string;
  username: string;
  nickname: string | null;
  avatar: string | null;
  description: string | null;
  certified: boolean;
  blockedAt: string;
};

export type ProfileAction =
  | { type: 'updateProfile'; profile: Profile }
  | { type: 'setLoading'; isLoading: boolean }
  | { type: 'setError'; error: string };

export type OpenKey = {
  id: string;
  userid: string;
  permissions: string[];
  usageCount?: number;
  lastUsedAt?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type OpenKeyUsageLog = {
  id: string;
  openKeyId: string;
  endpoint: string;
  method: string;
  clientIp: string | null;
  userAgent: string | null;
  statusCode: number | null;
  responseTime: number | null;
  errorMessage: string | null;
  createdAt: string;
};

export type OpenKeys = OpenKey[];

export type OpenKeysAction =
  | { type: 'addOne'; openKey: OpenKey }
  | { type: 'addMore'; openKeys: OpenKeys }
  | { type: 'init'; openKeys: OpenKeys }
  | { type: 'updateOne'; openKey: OpenKey }
  | { type: 'delete'; openKeyid: string };

export type HeatMapDay = {
  date: Date;
  notesCount: number;
};

export type TempState = {
  sendNewOne: null | Rote;
  editOne: null | Rote;
  removeOne: null | string;
  newAttachments: null | Attachment[];
};

export type ApiGetRotesParams = {
  archived?: boolean;
  apiType?: 'mine' | 'public' | 'userPublic' | 'botUnread';
  viewerScope?: string;
  params?: {
    username?: string;
    botIds?: string[];
    limit?: number;
    skip?: number;
    archived?: boolean;
    tag?: string | string[];
    keyword?: string;
    date?: string;
  };
};

export type Statistics = {
  roteCount: number;
  attachmentCount: number;
  articleCount: number;
};

export interface Subscription {
  keys: {
    auth: string;
    p256dh: string;
  };
  id: string;
  userid: string;
  endpoint: string;
  status?: string;
  note?: string;
  expirationTime: string | null;
  createdAt: string;
  updatedAt: string;
}
