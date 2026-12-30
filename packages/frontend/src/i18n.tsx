import type { ComponentChildren } from 'preact';
import { createContext } from 'preact';
import { useContext, useEffect, useMemo, useState } from 'preact/hooks';
import i18next from 'i18next';

export type Locale = 'en' | 'zh' | 'ja' | 'it' | 'tr' | 'fr';

export const SUPPORTED_LOCALES: Array<{ code: Locale; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'zh', label: '中文' },
  { code: 'ja', label: '日本語' },
  { code: 'it', label: 'Italiano' },
  { code: 'tr', label: 'Türkçe' },
  { code: 'fr', label: 'Français' },
];

const LOCALE_LANG_ATTRIBUTES: Record<Locale, string> = {
  en: 'en',
  zh: 'zh-CN',
  ja: 'ja',
  it: 'it',
  tr: 'tr',
  fr: 'fr',
};

const STORAGE_KEY = 'arc_locale';

const en = {
  app: {
    title: 'ARC Discord Team Manager',
    subtitle: 'Manage Team Rep and Point of Contact roles for ARC Robotics Discord.',
  },
  common: {
    loading: 'Loading...',
    loginWithDiscord: 'Login with Discord',
    backHome: 'Back to Home',
    backDashboard: 'Back to Dashboard',
    operator: 'Operator',
    serverDev: 'Server Dev',
    teamRep: 'Team Rep',
    poc: 'Point of Contact',
  },
  nav: {
    signOut: 'Sign out',
    language: 'Language',
    translationDisclaimer: 'Translations may be machine-assisted and contain inaccuracies.',
  },
  footer: {
    tagline: 'ARC Robotics · Discord Team Manager',
  },
  notFound: {
    title: 'Page Not Found',
    body: 'The page you requested does not exist.',
  },
  auth: {
    required: 'Authentication Required',
    requiredBody: 'Please sign in with your Discord account to access this page.',
    checking: 'Checking your session...',
    completing: 'Completing sign in...',
    error: 'Authentication error: {{error}}',
  },
  home: {
    welcome: 'Welcome',
    welcomeBody: "Sign in with Discord to manage your team's leadership roles.",
    signedInAs: 'Signed in as {{username}}',
    youHoldPoc: 'You currently hold the Point of Contact role.',
    yourTeam: 'Your Team',
    yourTeams: 'Your Teams',
    yourTeamsBody: 'Manage Points of Contact or transfer your Team Rep role.',
    code: 'Code:',
    copied: 'Copied!',
    copyCode: 'Copy team code',
    copyCodeAria: 'Copy code for {{team}}',
    managePocs: 'Manage POCs',
    transfer: 'Transfer',
    claimTeam: 'Claim a Team',
    claimBody: 'Have a team code from an ARC Operator? Enter it below to claim the Team Rep role.',
    teamCode: 'Team code',
    continue: 'Continue',
  },
  teamStatus: {
    checking: 'Checking your Discord roles...',
    teamRepGranted: 'You have been granted the Team Rep role.',
    syncFailed: 'Team Rep saved in the database, but Discord role sync failed: {{error}}.',
    retrySync: 'Retry Discord Sync',
    retryingSync: 'Retrying sync...',
    synced: 'Discord roles synced successfully.',
    syncStillFailing: 'Discord role sync is still failing: {{error}}.',
    failedLoad: 'Failed to load team status',
    couldNotAcquire: 'Could not acquire Team Rep role',
    couldNotRetry: 'Could not retry Discord sync',
    signInPrompt:
      'Sign in with Discord to verify your role or claim Team Rep access for this team.',
    claimTitle: 'Claim Team Rep Role',
    claimBody: 'You were given this team URL and do not currently have the Team Rep role.',
    acquire: 'Acquire Team Rep Role',
    assigning: 'Assigning role...',
    pocsTitle: 'Points of Contact ({{count}})',
    pocsBody: 'Add or remove Point of Contact roles for your team.',
    transferTitle: 'Transfer Team Rep Role',
    transferBody: 'Generate a one-time transfer link for your successor.',
    transferBtn: 'Transfer Team Rep',
    alreadyClaimed: 'Team Already Claimed',
    noActions: 'No Team Actions Available',
    pocNoAccess:
      'You are a Point of Contact for this team. POC membership does not grant management access; only the Team Rep can manage Points of Contact or transfer the team.',
    teamHasRep:
      'This team already has a Team Rep. Only the Team Rep can manage Points of Contact or transfer the team.',
  },
  teamList: {
    title: 'Operator Dashboard: Teams',
    subtitle: 'Create teams and share their code or link with Team Reps.',
    placeholder: 'New team name (e.g. Purdue ARC)',
    create: 'Create Team',
    creating: 'Creating...',
    loading: 'Loading teams...',
    empty: 'No teams created yet.',
    code: 'Code:',
    copiedCode: 'Copied code!',
    copyCode: 'Copy team code',
    copyCodeAria: 'Copy code for {{team}}',
    copiedUrl: 'Copied URL!',
    copyLink: 'Copy team link',
    copyLinkAria: 'Copy link for {{team}}',
    meta: 'POCs: {{count}} · Created {{date}}',
    managePocs: 'Manage POCs',
    failedLoad: 'Failed to load teams',
    failedCreate: 'Failed to create team',
  },
  pocManager: {
    title: 'Point of Contact Management',
    subtitle:
      'Add Discord members by username to grant them the Point of Contact role for your team.',
    onlyManager: 'Only a Team Rep or Operator can manage Points of Contact for this team.',
    placeholder: 'Discord username (e.g. student_member)',
    add: 'Add POC',
    adding: 'Adding...',
    confirmIntro: 'No exact Discord username match for {{username}}. Select the right member:',
    noCandidates: 'No matching members were returned by Discord.',
    addMember: 'Add this member',
    cancel: 'Cancel',
    none: 'No Points of Contact assigned to this team yet.',
    meta: 'ID: {{id}} · Added {{date}}',
    remove: 'Remove',
    failedLoad: 'Failed to load Points of Contact',
    failedAdd: 'Failed to add Point of Contact',
    failedRemove: 'Failed to remove Point of Contact',
    added: 'Added {{username}} as a Point of Contact.',
    removed: 'Removed {{username}} from Points of Contact.',
    syncWarning:
      'Saved to the database, but Discord role sync failed: {{error}}. Retry the action when ready.',
  },
  selfRemove: {
    defaultDone:
      'Your Point of Contact role has been removed. Refresh to update your session view.',
    syncFailed:
      'Database updated, but Discord role sync failed: {{error}}. You can retry from the team page.',
    keptTeams:
      'Removed your POC membership from other teams. You keep POC membership on teams where you are Team Rep.',
    button: 'Remove My Point of Contact Role',
    removing: 'Removing...',
    failed: 'Failed to remove POC role',
  },
  transfer: {
    title: 'Team Rep Role Transfer',
    titleWithTeam: 'Transfer: {{team}}',
    generated: 'Transfer link generated. Share it with your incoming Team Rep.',
    failedInitiate: 'Failed to initiate transfer',
    confirmSuccess: 'Team Rep role transferred successfully!',
    syncFailedList:
      'Database updated, but Discord role sync failed for {{users}}. An Operator can retry syncing the affected user.',
    failedConfirm: 'Failed to confirm transfer',
    synced: 'Your Discord roles synced successfully.',
    syncStillFailing: 'Discord role sync is still failing: {{error}}.',
    couldNotRetry: 'Could not retry Discord sync',
    retryMine: 'Retry My Discord Sync',
    retrying: 'Retrying sync...',
    used: 'This transfer link has been used. You can manage the team from its dashboard.',
    goDashboard: 'Go to Team Dashboard',
    acceptBody:
      "Accepting this transfer will grant you the Team Rep role and immediately remove the current Team Rep's access to manage this team.",
    acceptConfirm: 'Accept & Confirm Team Rep Transfer',
    transferring: 'Transferring...',
    initiateBody:
      'Share a one-time transfer link with your incoming Team Rep. Once they accept it, your Team Rep role and access to manage this team will be removed immediately. You will remain a Point of Contact for this team; the new Team Rep can remove that if desired.',
    activeLinkAria: 'Active transfer link',
    copied: 'Copied!',
    copyLink: 'Copy transfer link',
    oneTimeUse: 'One-time use',
    expires: 'Expires {{date}}',
    replaceLink: 'Replace Link',
    replacing: 'Replacing...',
    generate: 'Generate Transfer Link',
    generating: 'Generating...',
    onlyRep: 'Only the current Team Rep can initiate a role transfer.',
    loadingDetails: 'Loading transfer details...',
    loadingLink: 'Loading transfer link...',
    invalidTitle: 'Transfer Link Invalid or Expired',
    invalidBody: 'Ask your current Team Rep to generate a new transfer link.',
  },
  mock: {
    title: 'Local Dev Discord Login',
    runningIn: 'Running in',
    chooseAccount: 'Choose a test Discord account to sign in:',
    signIn: 'Sign In',
    signingIn: 'Signing in...',
    failed: 'Mock login failed',
    disabled: 'Mock login is disabled outside mock mode. Redirecting...',
    noRole: 'No Leadership Role',
  },
};

const zh: typeof en = {
  app: {
    title: 'ARC Discord 队伍管理',
    subtitle: '管理 ARC Robotics Discord 的 Team Rep 和 Point of Contact 角色。',
  },
  common: {
    loading: '加载中...',
    loginWithDiscord: '使用 Discord 登录',
    backHome: '返回首页',
    backDashboard: '返回控制面板',
    operator: 'Operator',
    serverDev: 'Server Dev',
    teamRep: 'Team Rep',
    poc: 'Point of Contact',
  },
  nav: {
    signOut: '退出登录',
    language: '语言',
    translationDisclaimer: '翻译可能由机器辅助生成，可能存在不准确之处。',
  },
  footer: {
    tagline: 'ARC Robotics · Discord 队伍管理',
  },
  notFound: {
    title: '页面未找到',
    body: '您请求的页面不存在。',
  },
  auth: {
    required: '需要登录',
    requiredBody: '请使用您的 Discord 账户登录以访问此页面。',
    checking: '正在检查登录状态...',
    completing: '正在完成登录...',
    error: '登录错误：{{error}}',
  },
  home: {
    welcome: '欢迎',
    welcomeBody: '使用 Discord 登录以管理您队伍的领导角色。',
    signedInAs: '已登录为 {{username}}',
    youHoldPoc: '您目前拥有 Point of Contact 角色。',
    yourTeam: '您的队伍',
    yourTeams: '您的队伍',
    yourTeamsBody: '管理 Point of Contact 或转让您的 Team Rep 角色。',
    code: '代码：',
    copied: '已复制！',
    copyCode: '复制队伍代码',
    copyCodeAria: '复制 {{team}} 的代码',
    managePocs: '管理 POC',
    transfer: '转让',
    claimTeam: '认领队伍',
    claimBody: '有 ARC Operator 提供的队伍代码？在下方输入以认领 Team Rep 角色。',
    teamCode: '队伍代码',
    continue: '继续',
  },
  teamStatus: {
    checking: '正在检查您的 Discord 角色...',
    teamRepGranted: '您已获得 Team Rep 角色。',
    syncFailed: 'Team Rep 已保存到数据库，但 Discord 角色同步失败：{{error}}。',
    retrySync: '重试 Discord 同步',
    retryingSync: '正在重试同步...',
    synced: 'Discord 角色同步成功。',
    syncStillFailing: 'Discord 角色同步仍然失败：{{error}}。',
    failedLoad: '加载队伍状态失败',
    couldNotAcquire: '无法获取 Team Rep 角色',
    couldNotRetry: '无法重试 Discord 同步',
    signInPrompt: '使用 Discord 登录以验证您的角色或认领此队伍的 Team Rep 权限。',
    claimTitle: '认领 Team Rep 角色',
    claimBody: '您收到了此队伍链接，但目前没有 Team Rep 角色。',
    acquire: '获取 Team Rep 角色',
    assigning: '正在分配角色...',
    pocsTitle: 'Point of Contact ({{count}})',
    pocsBody: '为您队伍添加或移除 Point of Contact 角色。',
    transferTitle: '转让 Team Rep 角色',
    transferBody: '为您的继任者生成一次性转让链接。',
    transferBtn: '转让 Team Rep',
    alreadyClaimed: '队伍已被认领',
    noActions: '暂无可用操作',
    pocNoAccess:
      '您是该队伍的 Point of Contact。POC 身份不授予管理权限；只有 Team Rep 可以管理 Point of Contact 或转让队伍。',
    teamHasRep: '此队伍已有 Team Rep。只有 Team Rep 可以管理 Point of Contact 或转让队伍。',
  },
  teamList: {
    title: 'Operator 控制面板：队伍',
    subtitle: '创建队伍并将其代码或链接分享给 Team Rep。',
    placeholder: '新队伍名称（例如 Purdue ARC）',
    create: '创建队伍',
    creating: '正在创建...',
    loading: '正在加载队伍...',
    empty: '尚未创建任何队伍。',
    code: '代码：',
    copiedCode: '已复制代码！',
    copyCode: '复制队伍代码',
    copyCodeAria: '复制 {{team}} 的代码',
    copiedUrl: '已复制链接！',
    copyLink: '复制队伍链接',
    copyLinkAria: '复制 {{team}} 的链接',
    meta: 'POC：{{count}} · 创建于 {{date}}',
    managePocs: '管理 POC',
    failedLoad: '加载队伍失败',
    failedCreate: '创建队伍失败',
  },
  pocManager: {
    title: 'Point of Contact 管理',
    subtitle: '通过用户名添加 Discord 成员，并授予其您队伍的 Point of Contact 角色。',
    onlyManager: '只有 Team Rep 或 Operator 可以管理此队伍的 Point of Contact。',
    placeholder: 'Discord 用户名（例如 student_member）',
    add: '添加 POC',
    adding: '正在添加...',
    confirmIntro: '没有完全匹配 {{username}} 的 Discord 用户名。请选择正确的成员：',
    noCandidates: 'Discord 没有返回匹配的成员。',
    addMember: '添加此成员',
    cancel: '取消',
    none: '此队伍尚未分配任何 Point of Contact。',
    meta: 'ID：{{id}} · 添加于 {{date}}',
    remove: '移除',
    failedLoad: '加载 Point of Contact 失败',
    failedAdd: '添加 Point of Contact 失败',
    failedRemove: '移除 Point of Contact 失败',
    added: '已将 {{username}} 添加为 Point of Contact。',
    removed: '已将 {{username}} 从 Point of Contact 中移除。',
    syncWarning: '已保存到数据库，但 Discord 角色同步失败：{{error}}。请在方便时重试该操作。',
  },
  selfRemove: {
    defaultDone: '您的 Point of Contact 角色已被移除。请刷新以更新会话视图。',
    syncFailed: '数据库已更新，但 Discord 角色同步失败：{{error}}。您可以在队伍页面重试。',
    keptTeams: '已从其他队伍移除您的 POC 身份。在您担任 Team Rep 的队伍中，您仍保留 POC 身份。',
    button: '移除我的 Point of Contact 角色',
    removing: '正在移除...',
    failed: '移除 POC 角色失败',
  },
  transfer: {
    title: 'Team Rep 角色转让',
    titleWithTeam: '转让：{{team}}',
    generated: '转让链接已生成。请分享给您的新 Team Rep。',
    failedInitiate: '发起转让失败',
    confirmSuccess: 'Team Rep 角色转让成功！',
    syncFailedList:
      '数据库已更新，但以下用户的 Discord 角色同步失败：{{users}}。Operator 可以重试同步受影响的用户。',
    failedConfirm: '确认转让失败',
    synced: '您的 Discord 角色同步成功。',
    syncStillFailing: 'Discord 角色同步仍然失败：{{error}}。',
    couldNotRetry: '无法重试 Discord 同步',
    retryMine: '重试我的 Discord 同步',
    retrying: '正在重试同步...',
    used: '此转让链接已被使用。您可以从其控制面板管理该队伍。',
    goDashboard: '前往队伍控制面板',
    acceptBody: '接受此转让将授予您 Team Rep 角色，并立即移除当前 Team Rep 管理此队伍的权限。',
    acceptConfirm: '接受并确认 Team Rep 转让',
    transferring: '正在转让...',
    initiateBody:
      '与您的新 Team Rep 分享一次性转让链接。对方接受后，您的 Team Rep 角色和管理此队伍的权限将立即被移除。您将保留此队伍的 Point of Contact 角色；新 Team Rep 可根据需要移除。',
    activeLinkAria: '当前转让链接',
    copied: '已复制！',
    copyLink: '复制转让链接',
    oneTimeUse: '一次性使用',
    expires: '有效期至 {{date}}',
    replaceLink: '替换链接',
    replacing: '正在替换...',
    generate: '生成转让链接',
    generating: '正在生成...',
    onlyRep: '只有当前 Team Rep 可以发起角色转让。',
    loadingDetails: '正在加载转让详情...',
    loadingLink: '正在加载转让链接...',
    invalidTitle: '转让链接无效或已过期',
    invalidBody: '请让您当前的 Team Rep 生成新的转让链接。',
  },
  mock: {
    title: '本地开发 Discord 登录',
    runningIn: '当前运行模式：',
    chooseAccount: '选择一个测试 Discord 账户登录：',
    signIn: '登录',
    signingIn: '正在登录...',
    failed: '模拟登录失败',
    disabled: '模拟登录在非模拟模式下已禁用。正在跳转...',
    noRole: '无领导角色',
  },
};

const ja: typeof en = {
  app: {
    title: 'ARC Discord チーム管理',
    subtitle: 'ARC Robotics Discord の Team Rep と Point of Contact ロールを管理します。',
  },
  common: {
    loading: '読み込み中...',
    loginWithDiscord: 'Discord でログイン',
    backHome: 'ホームに戻る',
    backDashboard: 'ダッシュボードに戻る',
    operator: 'Operator',
    serverDev: 'Server Dev',
    teamRep: 'Team Rep',
    poc: 'Point of Contact',
  },
  nav: {
    signOut: 'サインアウト',
    language: '言語',
    translationDisclaimer: '翻訳は機械支援によるもので、不正確な箇所を含む場合があります。',
  },
  footer: {
    tagline: 'ARC Robotics · Discord チーム管理',
  },
  notFound: {
    title: 'ページが見つかりません',
    body: 'お探しのページは存在しません。',
  },
  auth: {
    required: '認証が必要です',
    requiredBody: 'このページにアクセスするには Discord アカウントでサインインしてください。',
    checking: 'セッションを確認中...',
    completing: 'サインインを完了中...',
    error: '認証エラー：{{error}}',
  },
  home: {
    welcome: 'ようこそ',
    welcomeBody: 'Discord でサインインしてチームのリーダーロールを管理しましょう。',
    signedInAs: '{{username}} としてサインイン中',
    youHoldPoc: '現在 Point of Contact ロールを保持しています。',
    yourTeam: 'あなたのチーム',
    yourTeams: 'あなたのチーム',
    yourTeamsBody: 'Point of Contact の管理や Team Rep ロールの譲渡ができます。',
    code: 'コード：',
    copied: 'コピーしました！',
    copyCode: 'チームコードをコピー',
    copyCodeAria: '{{team}} のコードをコピー',
    managePocs: 'POC を管理',
    transfer: '譲渡',
    claimTeam: 'チームを引き継ぐ',
    claimBody:
      'ARC Operator からチームコードを受け取りましたか？下に入力して Team Rep ロールを取得してください。',
    teamCode: 'チームコード',
    continue: '続行',
  },
  teamStatus: {
    checking: 'Discord ロールを確認中...',
    teamRepGranted: 'Team Rep ロールが付与されました。',
    syncFailed: 'Team Rep はデータベースに保存されましたが、Discord ロール同期に失敗しました：{{error}}。',
    retrySync: 'Discord 同期を再試行',
    retryingSync: '同期を再試行中...',
    synced: 'Discord ロールの同期に成功しました。',
    syncStillFailing: 'Discord ロール同期はまだ失敗しています：{{error}}。',
    failedLoad: 'チーム状態の読み込みに失敗しました',
    couldNotAcquire: 'Team Rep ロールを取得できませんでした',
    couldNotRetry: 'Discord 同期を再試行できませんでした',
    signInPrompt:
      'Discord でサインインしてロールを確認するか、このチームの Team Rep アクセスを取得してください。',
    claimTitle: 'Team Rep ロールを取得',
    claimBody: 'このチーム URL が共有されましたが、まだ Team Rep ロールを持っていません。',
    acquire: 'Team Rep ロールを取得',
    assigning: 'ロールを割り当て中...',
    pocsTitle: 'Point of Contact ({{count}})',
    pocsBody: 'チームの Point of Contact ロールを追加または削除します。',
    transferTitle: 'Team Rep ロールを譲渡',
    transferBody: '後任者用の一回限りの譲渡リンクを生成します。',
    transferBtn: 'Team Rep を譲渡',
    alreadyClaimed: 'チームはすでに引き継がれています',
    noActions: '利用可能な操作はありません',
    pocNoAccess:
      'あなたはこのチームの Point of Contact です。POC メンバーシップには管理権限はありません。Point of Contact の管理やチームの譲渡は Team Rep のみが行えます。',
    teamHasRep:
      'このチームにはすでに Team Rep がいます。Point of Contact の管理やチームの譲渡は Team Rep のみが行えます。',
  },
  teamList: {
    title: 'Operator ダッシュボード：チーム',
    subtitle: 'チームを作成し、コードやリンクを Team Rep と共有します。',
    placeholder: '新しいチーム名（例：Purdue ARC）',
    create: 'チームを作成',
    creating: '作成中...',
    loading: 'チームを読み込み中...',
    empty: 'まだチームは作成されていません。',
    code: 'コード：',
    copiedCode: 'コードをコピーしました！',
    copyCode: 'チームコードをコピー',
    copyCodeAria: '{{team}} のコードをコピー',
    copiedUrl: 'URL をコピーしました！',
    copyLink: 'チームリンクをコピー',
    copyLinkAria: '{{team}} のリンクをコピー',
    meta: 'POC：{{count}} · 作成日 {{date}}',
    managePocs: 'POC を管理',
    failedLoad: 'チームの読み込みに失敗しました',
    failedCreate: 'チームの作成に失敗しました',
  },
  pocManager: {
    title: 'Point of Contact 管理',
    subtitle:
      'Discord メンバーをユーザー名で追加し、チームの Point of Contact ロールを付与します。',
    onlyManager: 'このチームの Point of Contact を管理できるのは Team Rep または Operator のみです。',
    placeholder: 'Discord ユーザー名（例：student_member）',
    add: 'POC を追加',
    adding: '追加中...',
    confirmIntro:
      '{{username}} に完全一致する Discord ユーザー名が見つかりません。正しいメンバーを選択してください：',
    noCandidates: 'Discord から一致するメンバーは返されませんでした。',
    addMember: 'このメンバーを追加',
    cancel: 'キャンセル',
    none: 'このチームにはまだ Point of Contact が割り当てられていません。',
    meta: 'ID：{{id}} · 追加日 {{date}}',
    remove: '削除',
    failedLoad: 'Point of Contact の読み込みに失敗しました',
    failedAdd: 'Point of Contact の追加に失敗しました',
    failedRemove: 'Point of Contact の削除に失敗しました',
    added: '{{username}} を Point of Contact として追加しました。',
    removed: '{{username}} を Point of Contact から削除しました。',
    syncWarning:
      'データベースに保存されましたが、Discord ロール同期に失敗しました：{{error}}。準備ができたら再試行してください。',
  },
  selfRemove: {
    defaultDone:
      'Point of Contact ロールが削除されました。セッション表示を更新するには再読み込みしてください。',
    syncFailed:
      'データベースは更新されましたが、Discord ロール同期に失敗しました：{{error}}。チームページから再試行できます。',
    keptTeams:
      '他のチームから POC メンバーシップを削除しました。Team Rep を務めるチームでは POC メンバーシップが保持されます。',
    button: 'Point of Contact ロールを削除',
    removing: '削除中...',
    failed: 'POC ロールの削除に失敗しました',
  },
  transfer: {
    title: 'Team Rep ロールの譲渡',
    titleWithTeam: '譲渡：{{team}}',
    generated: '譲渡リンクを生成しました。新しい Team Rep と共有してください。',
    failedInitiate: '譲渡の開始に失敗しました',
    confirmSuccess: 'Team Rep ロールの譲渡が完了しました！',
    syncFailedList:
      'データベースは更新されましたが、{{users}} の Discord ロール同期に失敗しました。Operator が影響を受けたユーザーの同期を再試行できます。',
    failedConfirm: '譲渡の確認に失敗しました',
    synced: 'Discord ロールの同期に成功しました。',
    syncStillFailing: 'Discord ロール同期はまだ失敗しています：{{error}}。',
    couldNotRetry: 'Discord 同期を再試行できませんでした',
    retryMine: '自分の Discord 同期を再試行',
    retrying: '同期を再試行中...',
    used: 'この譲渡リンクは使用済みです。チームのダッシュボードから管理できます。',
    goDashboard: 'チームダッシュボードへ',
    acceptBody:
      'この譲渡を受け入れると Team Rep ロールが付与され、現在の Team Rep のチーム管理権限が即座に削除されます。',
    acceptConfirm: 'Team Rep 譲渡を受け入れて確認',
    transferring: '譲渡中...',
    initiateBody:
      '新しい Team Rep と一回限りの譲渡リンクを共有してください。相手が受け入れると、あなたの Team Rep ロールとチーム管理権限は即座に削除されます。このチームの Point of Contact としては残りますが、新しい Team Rep が必要に応じて削除できます。',
    activeLinkAria: '有効な譲渡リンク',
    copied: 'コピーしました！',
    copyLink: '譲渡リンクをコピー',
    oneTimeUse: '一回限り',
    expires: '有効期限 {{date}}',
    replaceLink: 'リンクを置き換える',
    replacing: '置き換え中...',
    generate: '譲渡リンクを生成',
    generating: '生成中...',
    onlyRep: 'ロール譲渡を開始できるのは現在の Team Rep のみです。',
    loadingDetails: '譲渡の詳細を読み込み中...',
    loadingLink: '譲渡リンクを読み込み中...',
    invalidTitle: '譲渡リンクが無効または期限切れです',
    invalidBody: '現在の Team Rep に新しい譲渡リンクを生成してもらってください。',
  },
  mock: {
    title: 'ローカル開発用 Discord ログイン',
    runningIn: '実行モード：',
    chooseAccount: 'サインインするテスト用 Discord アカウントを選択してください：',
    signIn: 'サインイン',
    signingIn: 'サインイン中...',
    failed: 'モックログインに失敗しました',
    disabled: 'モックログインはモックモード以外では無効です。リダイレクト中...',
    noRole: 'リーダーロールなし',
  },
};

const it: typeof en = {
  app: {
    title: 'Gestione team Discord ARC',
    subtitle: 'Gestisci i ruoli Team Rep e Point of Contact per il Discord di ARC Robotics.',
  },
  common: {
    loading: 'Caricamento...',
    loginWithDiscord: 'Accedi con Discord',
    backHome: 'Torna alla home',
    backDashboard: 'Torna alla dashboard',
    operator: 'Operator',
    serverDev: 'Server Dev',
    teamRep: 'Team Rep',
    poc: 'Point of Contact',
  },
  nav: {
    signOut: 'Esci',
    language: 'Lingua',
    translationDisclaimer:
      'Le traduzioni possono essere generate con assistenza automatica e contenere imprecisioni.',
  },
  footer: {
    tagline: 'ARC Robotics · Gestione team Discord',
  },
  notFound: {
    title: 'Pagina non trovata',
    body: 'La pagina richiesta non esiste.',
  },
  auth: {
    required: 'Autenticazione richiesta',
    requiredBody: 'Accedi con il tuo account Discord per accedere a questa pagina.',
    checking: 'Verifica della sessione...',
    completing: 'Completamento accesso...',
    error: 'Errore di autenticazione: {{error}}',
  },
  home: {
    welcome: 'Benvenuto',
    welcomeBody: 'Accedi con Discord per gestire i ruoli di leadership del tuo team.',
    signedInAs: 'Accesso effettuato come {{username}}',
    youHoldPoc: 'Attualmente hai il ruolo Point of Contact.',
    yourTeam: 'Il tuo team',
    yourTeams: 'I tuoi team',
    yourTeamsBody: 'Gestisci i Point of Contact o trasferisci il tuo ruolo Team Rep.',
    code: 'Codice:',
    copied: 'Copiato!',
    copyCode: 'Copia codice team',
    copyCodeAria: 'Copia codice per {{team}}',
    managePocs: 'Gestisci POC',
    transfer: 'Trasferisci',
    claimTeam: 'Rivendica un team',
    claimBody:
      'Hai ricevuto un codice team da un ARC Operator? Inseriscilo qui sotto per ottenere il ruolo Team Rep.',
    teamCode: 'Codice team',
    continue: 'Continua',
  },
  teamStatus: {
    checking: 'Verifica dei tuoi ruoli Discord...',
    teamRepGranted: 'Ti è stato assegnato il ruolo Team Rep.',
    syncFailed:
      'Team Rep salvato nel database, ma la sincronizzazione dei ruoli Discord non è riuscita: {{error}}.',
    retrySync: 'Riprova sincronizzazione Discord',
    retryingSync: 'Nuovo tentativo di sincronizzazione...',
    synced: 'Ruoli Discord sincronizzati correttamente.',
    syncStillFailing: 'La sincronizzazione dei ruoli Discord sta ancora fallendo: {{error}}.',
    failedLoad: 'Impossibile caricare lo stato del team',
    couldNotAcquire: 'Impossibile ottenere il ruolo Team Rep',
    couldNotRetry: 'Impossibile riprovare la sincronizzazione Discord',
    signInPrompt:
      'Accedi con Discord per verificare il tuo ruolo o richiedere l’accesso Team Rep per questo team.',
    claimTitle: 'Richiedi ruolo Team Rep',
    claimBody: 'Hai ricevuto questo URL del team ma non hai ancora il ruolo Team Rep.',
    acquire: 'Ottieni ruolo Team Rep',
    assigning: 'Assegnazione ruolo...',
    pocsTitle: 'Point of Contact ({{count}})',
    pocsBody: 'Aggiungi o rimuovi ruoli Point of Contact per il tuo team.',
    transferTitle: 'Trasferisci ruolo Team Rep',
    transferBody: 'Genera un link di trasferimento monouso per il tuo successore.',
    transferBtn: 'Trasferisci Team Rep',
    alreadyClaimed: 'Team già rivendicato',
    noActions: 'Nessuna azione disponibile',
    pocNoAccess:
      'Sei un Point of Contact per questo team. L’appartenenza POC non concede accesso gestionale; solo il Team Rep può gestire i Point of Contact o trasferire il team.',
    teamHasRep:
      'Questo team ha già un Team Rep. Solo il Team Rep può gestire i Point of Contact o trasferire il team.',
  },
  teamList: {
    title: 'Dashboard Operator: team',
    subtitle: 'Crea team e condividi codice o link con i Team Rep.',
    placeholder: 'Nome nuovo team (es. Purdue ARC)',
    create: 'Crea team',
    creating: 'Creazione...',
    loading: 'Caricamento team...',
    empty: 'Nessun team creato finora.',
    code: 'Codice:',
    copiedCode: 'Codice copiato!',
    copyCode: 'Copia codice team',
    copyCodeAria: 'Copia codice per {{team}}',
    copiedUrl: 'URL copiato!',
    copyLink: 'Copia link team',
    copyLinkAria: 'Copia link per {{team}}',
    meta: 'POC: {{count}} · Creato {{date}}',
    managePocs: 'Gestisci POC',
    failedLoad: 'Impossibile caricare i team',
    failedCreate: 'Impossibile creare il team',
  },
  pocManager: {
    title: 'Gestione Point of Contact',
    subtitle:
      'Aggiungi membri Discord tramite nome utente per assegnare il ruolo Point of Contact al tuo team.',
    onlyManager:
      'Solo un Team Rep o un Operator può gestire i Point of Contact per questo team.',
    placeholder: 'Nome utente Discord (es. student_member)',
    add: 'Aggiungi POC',
    adding: 'Aggiunta...',
    confirmIntro:
      'Nessun nome utente Discord corrisponde esattamente a {{username}}. Seleziona il membro corretto:',
    noCandidates: 'Discord non ha restituito membri corrispondenti.',
    addMember: 'Aggiungi questo membro',
    cancel: 'Annulla',
    none: 'Nessun Point of Contact assegnato a questo team.',
    meta: 'ID: {{id}} · Aggiunto {{date}}',
    remove: 'Rimuovi',
    failedLoad: 'Impossibile caricare i Point of Contact',
    failedAdd: 'Impossibile aggiungere il Point of Contact',
    failedRemove: 'Impossibile rimuovere il Point of Contact',
    added: '{{username}} aggiunto come Point of Contact.',
    removed: '{{username}} rimosso dai Point of Contact.',
    syncWarning:
      'Salvato nel database, ma la sincronizzazione dei ruoli Discord non è riuscita: {{error}}. Riprova l’azione quando possibile.',
  },
  selfRemove: {
    defaultDone:
      'Il tuo ruolo Point of Contact è stato rimosso. Aggiorna per aggiornare la visualizzazione della sessione.',
    syncFailed:
      'Database aggiornato, ma la sincronizzazione dei ruoli Discord non è riuscita: {{error}}. Puoi riprovare dalla pagina del team.',
    keptTeams:
      'Hai rimosso la tua appartenenza POC dagli altri team. Mantieni l’appartenenza POC nei team di cui sei Team Rep.',
    button: 'Rimuovi il mio ruolo Point of Contact',
    removing: 'Rimozione...',
    failed: 'Impossibile rimuovere il ruolo POC',
  },
  transfer: {
    title: 'Trasferimento ruolo Team Rep',
    titleWithTeam: 'Trasferisci: {{team}}',
    generated: 'Link di trasferimento generato. Condividilo con il nuovo Team Rep.',
    failedInitiate: 'Impossibile avviare il trasferimento',
    confirmSuccess: 'Ruolo Team Rep trasferito correttamente!',
    syncFailedList:
      'Database aggiornato, ma la sincronizzazione dei ruoli Discord non è riuscita per {{users}}. Un Operator può riprovare la sincronizzazione degli utenti interessati.',
    failedConfirm: 'Impossibile confermare il trasferimento',
    synced: 'I tuoi ruoli Discord sono stati sincronizzati correttamente.',
    syncStillFailing: 'La sincronizzazione dei ruoli Discord sta ancora fallendo: {{error}}.',
    couldNotRetry: 'Impossibile riprovare la sincronizzazione Discord',
    retryMine: 'Riprova la mia sincronizzazione Discord',
    retrying: 'Nuovo tentativo di sincronizzazione...',
    used: 'Questo link di trasferimento è già stato usato. Puoi gestire il team dalla sua dashboard.',
    goDashboard: 'Vai alla dashboard del team',
    acceptBody:
      'Accettando questo trasferimento otterrai il ruolo Team Rep e verrà immediatamente rimosso l’accesso dell’attuale Team Rep alla gestione di questo team.',
    acceptConfirm: 'Accetta e conferma trasferimento Team Rep',
    transferring: 'Trasferimento...',
    initiateBody:
      'Condividi un link di trasferimento monouso con il nuovo Team Rep. Quando lo accetta, il tuo ruolo Team Rep e l’accesso alla gestione del team verranno rimossi immediatamente. Resterai un Point of Contact per questo team; il nuovo Team Rep potrà rimuoverlo se necessario.',
    activeLinkAria: 'Link di trasferimento attivo',
    copied: 'Copiato!',
    copyLink: 'Copia link di trasferimento',
    oneTimeUse: 'Monouso',
    expires: 'Scade {{date}}',
    replaceLink: 'Sostituisci link',
    replacing: 'Sostituzione...',
    generate: 'Genera link di trasferimento',
    generating: 'Generazione...',
    onlyRep: 'Solo l’attuale Team Rep può avviare un trasferimento di ruolo.',
    loadingDetails: 'Caricamento dettagli trasferimento...',
    loadingLink: 'Caricamento link di trasferimento...',
    invalidTitle: 'Link di trasferimento non valido o scaduto',
    invalidBody: 'Chiedi all’attuale Team Rep di generare un nuovo link di trasferimento.',
  },
  mock: {
    title: 'Login Discord per sviluppo locale',
    runningIn: 'In esecuzione in',
    chooseAccount: 'Scegli un account Discord di test per accedere:',
    signIn: 'Accedi',
    signingIn: 'Accesso...',
    failed: 'Login mock non riuscito',
    disabled: 'Il login mock è disabilitato fuori dalla modalità mock. Reindirizzamento...',
    noRole: 'Nessun ruolo di leadership',
  },
};

const tr: typeof en = {
  app: {
    title: 'ARC Discord Takım Yöneticisi',
    subtitle: 'ARC Robotics Discord için Team Rep ve Point of Contact rollerini yönetin.',
  },
  common: {
    loading: 'Yükleniyor...',
    loginWithDiscord: 'Discord ile giriş yap',
    backHome: 'Ana sayfaya dön',
    backDashboard: 'Panele dön',
    operator: 'Operator',
    serverDev: 'Server Dev',
    teamRep: 'Team Rep',
    poc: 'Point of Contact',
  },
  nav: {
    signOut: 'Çıkış yap',
    language: 'Dil',
    translationDisclaimer:
      'Çeviriler makine destekli olabilir ve yanlışlıklar içerebilir.',
  },
  footer: {
    tagline: 'ARC Robotics · Discord Takım Yöneticisi',
  },
  notFound: {
    title: 'Sayfa Bulunamadı',
    body: 'İstediğiniz sayfa mevcut değil.',
  },
  auth: {
    required: 'Kimlik Doğrulama Gerekli',
    requiredBody: 'Bu sayfaya erişmek için lütfen Discord hesabınızla giriş yapın.',
    checking: 'Oturumunuz kontrol ediliyor...',
    completing: 'Giriş tamamlanıyor...',
    error: 'Kimlik doğrulama hatası: {{error}}',
  },
  home: {
    welcome: 'Hoş geldiniz',
    welcomeBody: 'Takımınızın liderlik rollerini yönetmek için Discord ile giriş yapın.',
    signedInAs: '{{username}} olarak giriş yapıldı',
    youHoldPoc: 'Şu anda Point of Contact rolüne sahipsiniz.',
    yourTeam: 'Takımınız',
    yourTeams: 'Takımlarınız',
    yourTeamsBody: 'Point of Contact rollerini yönetin veya Team Rep rolünüzü devredin.',
    code: 'Kod:',
    copied: 'Kopyalandı!',
    copyCode: 'Takım kodunu kopyala',
    copyCodeAria: '{{team}} kodunu kopyala',
    managePocs: 'POC’ları yönet',
    transfer: 'Devret',
    claimTeam: 'Takımı üstlen',
    claimBody:
      'Bir ARC Operator’dan takım kodu mu aldınız? Team Rep rolünü almak için aşağıya girin.',
    teamCode: 'Takım kodu',
    continue: 'Devam',
  },
  teamStatus: {
    checking: 'Discord rolleriniz kontrol ediliyor...',
    teamRepGranted: 'Team Rep rolü verildi.',
    syncFailed:
      'Team Rep veritabanına kaydedildi, ancak Discord rol senkronizasyonu başarısız oldu: {{error}}.',
    retrySync: 'Discord senkronizasyonunu yeniden dene',
    retryingSync: 'Senkronizasyon yeniden deneniyor...',
    synced: 'Discord rolleri başarıyla senkronize edildi.',
    syncStillFailing: 'Discord rol senkronizasyonu hâlâ başarısız: {{error}}.',
    failedLoad: 'Takım durumu yüklenemedi',
    couldNotAcquire: 'Team Rep rolü alınamadı',
    couldNotRetry: 'Discord senkronizasyonu yeniden denenemedi',
    signInPrompt:
      'Rolünüzü doğrulamak veya bu takım için Team Rep erişimi almak için Discord ile giriş yapın.',
    claimTitle: 'Team Rep Rolünü Üstlen',
    claimBody: 'Bu takım URL’sini aldınız ancak henüz Team Rep rolüne sahip değilsiniz.',
    acquire: 'Team Rep Rolünü Al',
    assigning: 'Rol atanıyor...',
    pocsTitle: 'Point of Contact ({{count}})',
    pocsBody: 'Takımınız için Point of Contact rolleri ekleyin veya kaldırın.',
    transferTitle: 'Team Rep Rolünü Devret',
    transferBody: 'Halefiniz için tek kullanımlık bir devir bağlantısı oluşturun.',
    transferBtn: 'Team Rep Devret',
    alreadyClaimed: 'Takım Zaten Üstlenildi',
    noActions: 'Kullanılabilir Takım İşlemi Yok',
    pocNoAccess:
      'Bu takım için Point of Contact’sınız. POC üyeliği yönetim erişimi vermez; Point of Contact’ları yalnızca Team Rep yönetebilir veya takımı devredebilir.',
    teamHasRep:
      'Bu takımın zaten bir Team Rep’i var. Point of Contact’ları yalnızca Team Rep yönetebilir veya takımı devredebilir.',
  },
  teamList: {
    title: 'Operator Paneli: Takımlar',
    subtitle: 'Takımlar oluşturun ve kodlarını veya bağlantılarını Team Rep’lerle paylaşın.',
    placeholder: 'Yeni takım adı (örn. Purdue ARC)',
    create: 'Takım Oluştur',
    creating: 'Oluşturuluyor...',
    loading: 'Takımlar yükleniyor...',
    empty: 'Henüz takım oluşturulmadı.',
    code: 'Kod:',
    copiedCode: 'Kod kopyalandı!',
    copyCode: 'Takım kodunu kopyala',
    copyCodeAria: '{{team}} kodunu kopyala',
    copiedUrl: 'URL kopyalandı!',
    copyLink: 'Takım bağlantısını kopyala',
    copyLinkAria: '{{team}} bağlantısını kopyala',
    meta: 'POC: {{count}} · Oluşturulma {{date}}',
    managePocs: 'POC’ları yönet',
    failedLoad: 'Takımlar yüklenemedi',
    failedCreate: 'Takım oluşturulamadı',
  },
  pocManager: {
    title: 'Point of Contact Yönetimi',
    subtitle:
      'Takımınıza Point of Contact rolü vermek için Discord üyelerini kullanıcı adıyla ekleyin.',
    onlyManager: 'Bu takım için Point of Contact’ları yalnızca Team Rep veya Operator yönetebilir.',
    placeholder: 'Discord kullanıcı adı (örn. student_member)',
    add: 'POC Ekle',
    adding: 'Ekleniyor...',
    confirmIntro:
      '{{username}} için tam eşleşen Discord kullanıcı adı bulunamadı. Doğru üyeyi seçin:',
    noCandidates: 'Discord eşleşen üye döndürmedi.',
    addMember: 'Bu üyeyi ekle',
    cancel: 'İptal',
    none: 'Bu takıma henüz Point of Contact atanmadı.',
    meta: 'ID: {{id}} · Eklendi {{date}}',
    remove: 'Kaldır',
    failedLoad: 'Point of Contact’lar yüklenemedi',
    failedAdd: 'Point of Contact eklenemedi',
    failedRemove: 'Point of Contact kaldırılamadı',
    added: '{{username}} Point of Contact olarak eklendi.',
    removed: '{{username}} Point of Contact’lardan kaldırıldı.',
    syncWarning:
      'Veritabanına kaydedildi ancak Discord rol senkronizasyonu başarısız oldu: {{error}}. Hazır olduğunuzda işlemi yeniden deneyin.',
  },
  selfRemove: {
    defaultDone:
      'Point of Contact rolünüz kaldırıldı. Oturum görünümünü güncellemek için sayfayı yenileyin.',
    syncFailed:
      'Veritabanı güncellendi ancak Discord rol senkronizasyonu başarısız oldu: {{error}}. Takım sayfasından yeniden deneyebilirsiniz.',
    keptTeams:
      'Diğer takımlardaki POC üyeliğiniz kaldırıldı. Team Rep olduğunuz takımlarda POC üyeliğiniz korunur.',
    button: 'Point of Contact Rolümü Kaldır',
    removing: 'Kaldırılıyor...',
    failed: 'POC rolü kaldırılamadı',
  },
  transfer: {
    title: 'Team Rep Rolü Devri',
    titleWithTeam: 'Devret: {{team}}',
    generated: 'Devir bağlantısı oluşturuldu. Yeni Team Rep ile paylaşın.',
    failedInitiate: 'Devir başlatılamadı',
    confirmSuccess: 'Team Rep rolü başarıyla devredildi!',
    syncFailedList:
      'Veritabanı güncellendi ancak Discord rol senkronizasyonu şu kullanıcılar için başarısız oldu: {{users}}. Bir Operator etkilenen kullanıcının senkronizasyonunu yeniden deneyebilir.',
    failedConfirm: 'Devir onaylanamadı',
    synced: 'Discord rolleriniz başarıyla senkronize edildi.',
    syncStillFailing: 'Discord rol senkronizasyonu hâlâ başarısız: {{error}}.',
    couldNotRetry: 'Discord senkronizasyonu yeniden denenemedi',
    retryMine: 'Discord Senkronizasyonumu Yeniden Dene',
    retrying: 'Senkronizasyon yeniden deneniyor...',
    used: 'Bu devir bağlantısı zaten kullanıldı. Takımı panelinden yönetebilirsiniz.',
    goDashboard: 'Takım Paneline Git',
    acceptBody:
      'Bu devri kabul etmek size Team Rep rolünü verir ve mevcut Team Rep’in bu takımı yönetme erişimini hemen kaldırır.',
    acceptConfirm: 'Team Rep Devrini Kabul Et ve Onayla',
    transferring: 'Devrediliyor...',
    initiateBody:
      'Yeni Team Rep ile tek kullanımlık bir devir bağlantısı paylaşın. Kabul ettiğinde Team Rep rolünüz ve bu takımı yönetme erişiminiz hemen kaldırılır. Bu takımda Point of Contact olarak kalırsınız; yeni Team Rep isterse bunu kaldırabilir.',
    activeLinkAria: 'Etkin devir bağlantısı',
    copied: 'Kopyalandı!',
    copyLink: 'Devir bağlantısını kopyala',
    oneTimeUse: 'Tek kullanımlık',
    expires: 'Süresi {{date}} tarihinde dolar',
    replaceLink: 'Bağlantıyı Değiştir',
    replacing: 'Değiştiriliyor...',
    generate: 'Devir Bağlantısı Oluştur',
    generating: 'Oluşturuluyor...',
    onlyRep: 'Rol devrini yalnızca mevcut Team Rep başlatabilir.',
    loadingDetails: 'Devir ayrıntıları yükleniyor...',
    loadingLink: 'Devir bağlantısı yükleniyor...',
    invalidTitle: 'Devir Bağlantısı Geçersiz veya Süresi Dolmuş',
    invalidBody: 'Mevcut Team Rep’inizden yeni bir devir bağlantısı oluşturmasını isteyin.',
  },
  mock: {
    title: 'Yerel Geliştirme Discord Girişi',
    runningIn: 'Çalışma modu:',
    chooseAccount: 'Giriş yapmak için bir test Discord hesabı seçin:',
    signIn: 'Giriş Yap',
    signingIn: 'Giriş yapılıyor...',
    failed: 'Sahte giriş başarısız',
    disabled: 'Sahte giriş sahte mod dışında devre dışı. Yönlendiriliyor...',
    noRole: 'Liderlik Rolü Yok',
  },
};

const fr: typeof en = {
  app: {
    title: 'Gestionnaire d’équipes Discord ARC',
    subtitle: 'Gérez les rôles Team Rep et Point of Contact pour le Discord d’ARC Robotics.',
  },
  common: {
    loading: 'Chargement...',
    loginWithDiscord: 'Se connecter avec Discord',
    backHome: 'Retour à l’accueil',
    backDashboard: 'Retour au tableau de bord',
    operator: 'Operator',
    serverDev: 'Server Dev',
    teamRep: 'Team Rep',
    poc: 'Point of Contact',
  },
  nav: {
    signOut: 'Se déconnecter',
    language: 'Langue',
    translationDisclaimer:
      'Les traductions peuvent être assistées par machine et contenir des inexactitudes.',
  },
  footer: {
    tagline: 'ARC Robotics · Gestionnaire d’équipes Discord',
  },
  notFound: {
    title: 'Page introuvable',
    body: 'La page demandée n’existe pas.',
  },
  auth: {
    required: 'Authentification requise',
    requiredBody: 'Veuillez vous connecter avec votre compte Discord pour accéder à cette page.',
    checking: 'Vérification de votre session...',
    completing: 'Finalisation de la connexion...',
    error: 'Erreur d’authentification : {{error}}',
  },
  home: {
    welcome: 'Bienvenue',
    welcomeBody: 'Connectez-vous avec Discord pour gérer les rôles de direction de votre équipe.',
    signedInAs: 'Connecté en tant que {{username}}',
    youHoldPoc: 'Vous détenez actuellement le rôle Point of Contact.',
    yourTeam: 'Votre équipe',
    yourTeams: 'Vos équipes',
    yourTeamsBody: 'Gérez les Point of Contact ou transférez votre rôle Team Rep.',
    code: 'Code :',
    copied: 'Copié !',
    copyCode: 'Copier le code de l’équipe',
    copyCodeAria: 'Copier le code pour {{team}}',
    managePocs: 'Gérer les POC',
    transfer: 'Transférer',
    claimTeam: 'Revendiquer une équipe',
    claimBody:
      'Vous avez un code d’équipe fourni par un ARC Operator ? Saisissez-le ci-dessous pour obtenir le rôle Team Rep.',
    teamCode: 'Code d’équipe',
    continue: 'Continuer',
  },
  teamStatus: {
    checking: 'Vérification de vos rôles Discord...',
    teamRepGranted: 'Le rôle Team Rep vous a été attribué.',
    syncFailed:
      'Team Rep enregistré dans la base de données, mais la synchronisation des rôles Discord a échoué : {{error}}.',
    retrySync: 'Réessayer la synchronisation Discord',
    retryingSync: 'Nouvelle tentative de synchronisation...',
    synced: 'Rôles Discord synchronisés avec succès.',
    syncStillFailing: 'La synchronisation des rôles Discord échoue toujours : {{error}}.',
    failedLoad: 'Impossible de charger l’état de l’équipe',
    couldNotAcquire: 'Impossible d’obtenir le rôle Team Rep',
    couldNotRetry: 'Impossible de réessayer la synchronisation Discord',
    signInPrompt:
      'Connectez-vous avec Discord pour vérifier votre rôle ou demander l’accès Team Rep pour cette équipe.',
    claimTitle: 'Revendiquer le rôle Team Rep',
    claimBody: 'Ce lien d’équipe vous a été transmis et vous n’avez pas encore le rôle Team Rep.',
    acquire: 'Obtenir le rôle Team Rep',
    assigning: 'Attribution du rôle...',
    pocsTitle: 'Point of Contact ({{count}})',
    pocsBody: 'Ajoutez ou retirez des rôles Point of Contact pour votre équipe.',
    transferTitle: 'Transférer le rôle Team Rep',
    transferBody: 'Générez un lien de transfert à usage unique pour votre successeur.',
    transferBtn: 'Transférer Team Rep',
    alreadyClaimed: 'Équipe déjà revendiquée',
    noActions: 'Aucune action disponible',
    pocNoAccess:
      'Vous êtes un Point of Contact pour cette équipe. L’adhésion POC ne donne pas accès à la gestion ; seul le Team Rep peut gérer les Points of Contact ou transférer l’équipe.',
    teamHasRep:
      'Cette équipe a déjà un Team Rep. Seul le Team Rep peut gérer les Points of Contact ou transférer l’équipe.',
  },
  teamList: {
    title: 'Tableau de bord Operator : équipes',
    subtitle: 'Créez des équipes et partagez leur code ou leur lien avec les Team Rep.',
    placeholder: 'Nom de la nouvelle équipe (ex. Purdue ARC)',
    create: 'Créer l’équipe',
    creating: 'Création...',
    loading: 'Chargement des équipes...',
    empty: 'Aucune équipe créée pour le moment.',
    code: 'Code :',
    copiedCode: 'Code copié !',
    copyCode: 'Copier le code de l’équipe',
    copyCodeAria: 'Copier le code pour {{team}}',
    copiedUrl: 'URL copiée !',
    copyLink: 'Copier le lien de l’équipe',
    copyLinkAria: 'Copier le lien pour {{team}}',
    meta: 'POC : {{count}} · Créé le {{date}}',
    managePocs: 'Gérer les POC',
    failedLoad: 'Impossible de charger les équipes',
    failedCreate: 'Impossible de créer l’équipe',
  },
  pocManager: {
    title: 'Gestion des Points of Contact',
    subtitle:
      'Ajoutez des membres Discord par nom d’utilisateur pour leur attribuer le rôle Point of Contact de votre équipe.',
    onlyManager:
      'Seul un Team Rep ou un Operator peut gérer les Points of Contact de cette équipe.',
    placeholder: 'Nom d’utilisateur Discord (ex. student_member)',
    add: 'Ajouter un POC',
    adding: 'Ajout...',
    confirmIntro:
      'Aucun nom d’utilisateur Discord ne correspond exactement à {{username}}. Sélectionnez le bon membre :',
    noCandidates: 'Discord n’a renvoyé aucun membre correspondant.',
    addMember: 'Ajouter ce membre',
    cancel: 'Annuler',
    none: 'Aucun Point of Contact n’est encore attribué à cette équipe.',
    meta: 'ID : {{id}} · Ajouté le {{date}}',
    remove: 'Retirer',
    failedLoad: 'Impossible de charger les Points of Contact',
    failedAdd: 'Impossible d’ajouter le Point of Contact',
    failedRemove: 'Impossible de retirer le Point of Contact',
    added: '{{username}} ajouté comme Point of Contact.',
    removed: '{{username}} retiré des Points of Contact.',
    syncWarning:
      'Enregistré dans la base de données, mais la synchronisation des rôles Discord a échoué : {{error}}. Réessayez l’action lorsque possible.',
  },
  selfRemove: {
    defaultDone:
      'Votre rôle Point of Contact a été retiré. Actualisez la page pour mettre à jour l’affichage de votre session.',
    syncFailed:
      'Base de données mise à jour, mais la synchronisation des rôles Discord a échoué : {{error}}. Vous pouvez réessayer depuis la page de l’équipe.',
    keptTeams:
      'Votre adhésion POC a été retirée des autres équipes. Vous conservez l’adhésion POC dans les équipes où vous êtes Team Rep.',
    button: 'Retirer mon rôle Point of Contact',
    removing: 'Retrait...',
    failed: 'Impossible de retirer le rôle POC',
  },
  transfer: {
    title: 'Transfert du rôle Team Rep',
    titleWithTeam: 'Transfert : {{team}}',
    generated: 'Lien de transfert généré. Partagez-le avec le nouveau Team Rep.',
    failedInitiate: 'Impossible de lancer le transfert',
    confirmSuccess: 'Rôle Team Rep transféré avec succès !',
    syncFailedList:
      'Base de données mise à jour, mais la synchronisation des rôles Discord a échoué pour {{users}}. Un Operator peut réessayer la synchronisation des utilisateurs concernés.',
    failedConfirm: 'Impossible de confirmer le transfert',
    synced: 'Vos rôles Discord ont été synchronisés avec succès.',
    syncStillFailing: 'La synchronisation des rôles Discord échoue toujours : {{error}}.',
    couldNotRetry: 'Impossible de réessayer la synchronisation Discord',
    retryMine: 'Réessayer ma synchronisation Discord',
    retrying: 'Nouvelle tentative de synchronisation...',
    used: 'Ce lien de transfert a déjà été utilisé. Vous pouvez gérer l’équipe depuis son tableau de bord.',
    goDashboard: 'Aller au tableau de bord de l’équipe',
    acceptBody:
      'Accepter ce transfert vous attribuera le rôle Team Rep et retirera immédiatement l’accès du Team Rep actuel à la gestion de cette équipe.',
    acceptConfirm: 'Accepter et confirmer le transfert Team Rep',
    transferring: 'Transfert...',
    initiateBody:
      'Partagez un lien de transfert à usage unique avec le nouveau Team Rep. Dès qu’il l’accepte, votre rôle Team Rep et votre accès à la gestion de cette équipe seront supprimés immédiatement. Vous resterez Point of Contact pour cette équipe ; le nouveau Team Rep pourra le retirer si souhaité.',
    activeLinkAria: 'Lien de transfert actif',
    copied: 'Copié !',
    copyLink: 'Copier le lien de transfert',
    oneTimeUse: 'Usage unique',
    expires: 'Expire le {{date}}',
    replaceLink: 'Remplacer le lien',
    replacing: 'Remplacement...',
    generate: 'Générer un lien de transfert',
    generating: 'Génération...',
    onlyRep: 'Seul le Team Rep actuel peut lancer un transfert de rôle.',
    loadingDetails: 'Chargement des détails du transfert...',
    loadingLink: 'Chargement du lien de transfert...',
    invalidTitle: 'Lien de transfert invalide ou expiré',
    invalidBody: 'Demandez à votre Team Rep actuel de générer un nouveau lien de transfert.',
  },
  mock: {
    title: 'Connexion Discord pour le développement local',
    runningIn: 'Exécution en mode',
    chooseAccount: 'Choisissez un compte Discord de test pour vous connecter :',
    signIn: 'Se connecter',
    signingIn: 'Connexion...',
    failed: 'Échec de la connexion simulée',
    disabled: 'La connexion simulée est désactivée hors du mode simulé. Redirection...',
    noRole: 'Aucun rôle de direction',
  },
};

function getInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'en';
  const stored = window.localStorage.getItem(STORAGE_KEY);
  if (stored && (SUPPORTED_LOCALES as Array<{ code: string }>).some((l) => l.code === stored)) {
    return stored as Locale;
  }
  const browserLanguage = window.navigator.language.toLowerCase();
  const matched = SUPPORTED_LOCALES.find((supported) =>
    browserLanguage.startsWith(supported.code),
  );
  return matched?.code ?? 'en';
}

const initialLocale = getInitialLocale();

void i18next.init({
  resources: {
    en: { translation: en },
    zh: { translation: zh },
    ja: { translation: ja },
    it: { translation: it },
    tr: { translation: tr },
    fr: { translation: fr },
  },
  lng: initialLocale,
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});

export type TranslateFn = (key: string, options?: Record<string, unknown>) => string;

function translate(key: string, options?: Record<string, unknown>): string {
  return (
    options ? i18next.t(key, options as Record<string, string | number>) : i18next.t(key)
  ) as string;
}

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: TranslateFn;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'en',
  setLocale: () => undefined,
  t: translate,
});

export function I18nProvider({ children }: { children: ComponentChildren }) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);

  useEffect(() => {
    document.documentElement.lang = LOCALE_LANG_ATTRIBUTES[locale];
  }, [locale]);

  const value = useMemo<I18nContextValue>(() => {
    const setLocale = (next: Locale) => {
      if (next === locale) return;
      void i18next.changeLanguage(next);
      window.localStorage.setItem(STORAGE_KEY, next);
      setLocaleState(next);
    };
    const t: TranslateFn = translate;
    return { locale, setLocale, t };
  }, [locale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useTranslation(): I18nContextValue {
  return useContext(I18nContext);
}
