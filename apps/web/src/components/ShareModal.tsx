import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileImage,
  Lock,
  Share2,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  formatDistance,
  formatDuration,
  type ShareLink,
  type SharePermission,
  type Trip,
} from '@tuling/shared';
import { api } from '../lib/api.ts';
import { getTransportDisplay } from './RouteSegmentModal.tsx';

interface ShareModalProps {
  open: boolean;
  dark: boolean;
  trip: Trip | null;
  onClose: () => void;
  onOpenPoster: () => void;
}

function buildMarkdownExport(trip: Trip): string {
  const lines: string[] = [
    `# ${trip.title}`,
    ``,
    `- 目的地：${trip.destinationCity}`,
    `- 总天数：${trip.days.length} 天`,
    `- 导出自：图灵 TuLing AI 地图`,
    ``,
  ];

  for (const day of trip.days) {
    const dayMeters = (day.segments ?? []).reduce((s, x) => s + x.distanceMeters, 0);
    const dayMins = (day.segments ?? []).reduce((s, x) => s + x.durationMinutes, 0);
    lines.push(
      `## ${day.title}（${day.places.length} 站${
        dayMeters > 0 ? ` · ${formatDistance(dayMeters)} · 约 ${formatDuration(dayMins)}` : ''
      }）`,
    );
    lines.push('');

    day.places.forEach((p, idx) => {
      lines.push(
        `### ${idx + 1}. ${p.name}${p.rating ? `（★ ${p.rating}）` : ''}${p.cost ? ` · ${p.cost}` : ''}`,
      );
      if (p.address) lines.push(`- 地址：${p.address}`);
      if (p.openTime) lines.push(`- 营业时间：${p.openTime}`);
      if (p.notes) lines.push(`- 攻略贴士：${p.notes}`);
      lines.push('');

      const next = day.places[idx + 1];
      const seg = next
        ? day.segments?.find((s) => s.fromPlaceId === p.id && s.toPlaceId === next.id)
        : undefined;
      if (next && seg) {
        const t = getTransportDisplay(seg);
        lines.push(
          `> ${t.emoji} ${t.label}前往 **${next.name}**：${formatDistance(seg.distanceMeters)} · ${formatDuration(seg.durationMinutes)}${
            seg.note ? `（${seg.note}）` : ''
          }`,
        );
        lines.push('');
      }
    });
  }
  return lines.join('\n');
}

export function ShareModal({ open, dark, trip, onClose, onOpenPoster }: ShareModalProps) {
  const [shares, setShares] = useState<ShareLink[]>([]);
  const [permission, setPermission] = useState<SharePermission>('collaborate');
  const [passcode, setPasscode] = useState('');
  const [expiresInDays, setExpiresInDays] = useState(30);
  const [creating, setCreating] = useState(false);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !trip) return;
    api.listShares(trip.id).then((res) => setShares(res.shares)).catch(() => {});
  }, [open, trip]);

  if (!open || !trip) return null;

  const glass = dark ? 'apple-glass-dark text-zinc-100' : 'apple-glass text-zinc-900';
  const muted = dark ? 'text-zinc-400' : 'text-zinc-500';
  const inputCls = dark
    ? 'w-full rounded-xl border border-white/15 bg-white/8 px-3 py-2 text-xs text-white outline-none focus:border-blue-500'
    : 'w-full rounded-xl border border-black/10 bg-white px-3 py-2 text-xs text-zinc-900 outline-none focus:border-blue-500';

  const makeShareUrl = (token: string) => {
    const origin =
      window.location.protocol === 'http:' || window.location.protocol === 'https:'
        ? window.location.origin
        : 'http://localhost:5173';
    return `${origin}/share/${token}`;
  };

  const handleCreate = async () => {
    setCreating(true);
    try {
      const res = await api.createShare(trip.id, {
        permission,
        passcode: passcode.trim() || undefined,
        expiresInDays: expiresInDays > 0 ? expiresInDays : undefined,
      });
      setShares(res.shares);
      setPasscode('');
    } finally {
      setCreating(false);
    }
  };

  const handleCopy = async (token: string) => {
    const url = makeShareUrl(token);
    await navigator.clipboard.writeText(url);
    setCopiedToken(token);
    setTimeout(() => setCopiedToken(null), 1800);
  };

  const handleExportMd = () => {
    const md = buildMarkdownExport(trip);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${trip.title}.md`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-sm">
      <div className={`flex max-h-[86vh] w-[620px] max-w-full flex-col overflow-hidden rounded-[28px] ${glass}`}>
        <div className="flex items-center justify-between border-b border-black/6 px-6 py-4 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-sm">
              <Share2 className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-[16px] font-semibold">多人一起看 · 分享与导出</h2>
              <p className={`text-xs ${muted}`}>
                生成免登录链接发到微信群，朋友可直接看地图、点赞投票、留言备注
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 hover:bg-black/6 dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="thin-scroll flex-1 space-y-5 overflow-y-auto p-6">
          {/* Security Banner */}
          <div className="flex items-center gap-2 rounded-2xl bg-emerald-500/12 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>
              安全隔离已开启：分享页绝不暴露你的 DeepSeek Key、高德服务端 Key、MCP 配置及其他私人行程。
            </span>
          </div>

          {/* Create Share Form */}
          <div
            className={`space-y-3 rounded-2xl border p-4 ${
              dark ? 'border-white/10 bg-white/5' : 'border-black/6 bg-white/80'
            }`}
          >
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setPermission('collaborate')}
                className={`rounded-2xl border p-3 text-left transition ${
                  permission === 'collaborate'
                    ? 'border-blue-500 bg-blue-500/10'
                    : dark
                      ? 'border-white/10 hover:bg-white/8'
                      : 'border-black/8 hover:bg-black/4'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Users className="h-3.5 w-3.5 text-blue-500" />
                  <span>同行协作模式（推荐）</span>
                </div>
                <p className={`mt-1 text-[11px] ${muted}`}>
                  朋友免登录看地图、给景点点赞投票、留言讨论，实时同步
                </p>
              </button>
              <button
                type="button"
                onClick={() => setPermission('read')}
                className={`rounded-2xl border p-3 text-left transition ${
                  permission === 'read'
                    ? 'border-blue-500 bg-blue-500/10'
                    : dark
                      ? 'border-white/10 hover:bg-white/8'
                      : 'border-black/8 hover:bg-black/4'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <ExternalLink className="h-3.5 w-3.5 text-emerald-500" />
                  <span>纯只读观看模式</span>
                </div>
                <p className={`mt-1 text-[11px] ${muted}`}>
                  只能浏览地图路线、实景图和唤起高德导航，不可投票留言
                </p>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium">访问口令（可选，留空免口令）</label>
                <input
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="例如：8888"
                  maxLength={16}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">链接有效期</label>
                <select
                  value={expiresInDays}
                  onChange={(e) => setExpiresInDays(Number(e.target.value))}
                  className={inputCls}
                >
                  <option value={7} className="text-zinc-900">
                    7 天有效
                  </option>
                  <option value={30} className="text-zinc-900">
                    30 天有效
                  </option>
                  <option value={0} className="text-zinc-900">
                    永久有效（可随时撤回）
                  </option>
                </select>
              </div>
            </div>

            <button
              type="button"
              onClick={handleCreate}
              disabled={creating}
              className="flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-medium text-white shadow-sm hover:bg-blue-700 disabled:opacity-40"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>一键生成分享链接</span>
            </button>
          </div>

          {/* Active Share Links */}
          <div>
            <div className="mb-2 text-xs font-semibold">已生成的分享链接 ({shares.length})</div>
            {shares.length === 0 ? (
              <p className={`text-xs ${muted}`}>还没有分享链接，点击上方按钮即可生成。</p>
            ) : (
              <div className="space-y-2">
                {shares.map((s) => {
                  const fullUrl = makeShareUrl(s.token);
                  return (
                    <div
                      key={s.token}
                      className={`flex items-center justify-between gap-2 rounded-2xl border p-3 ${
                        dark ? 'border-white/10 bg-white/5' : 'border-black/6 bg-white/80'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-xs font-medium">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              s.permission === 'collaborate'
                                ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                                : 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-300'
                            }`}
                          >
                            {s.permission === 'collaborate' ? '协作投票' : '只读观看'}
                          </span>
                          {s.hasPasscode && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-700 dark:text-amber-300">
                              <Lock className="h-2.5 w-2.5" />
                              需口令
                            </span>
                          )}
                        </div>
                        <div className={`mt-1 truncate font-mono text-[11px] ${muted}`}>
                          {fullUrl}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleCopy(s.token)}
                          className="flex items-center gap-1 rounded-xl bg-blue-600 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-blue-700"
                        >
                          {copiedToken === s.token ? (
                            <>
                              <Check className="h-3 w-3" />
                              <span>已复制</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>复制</span>
                            </>
                          )}
                        </button>
                        <a
                          href={fullUrl}
                          target="_blank"
                          rel="noreferrer"
                          title="新标签预览分享页"
                          className={`rounded-xl border p-1.5 ${
                            dark ? 'border-white/15 hover:bg-white/10' : 'border-black/10 hover:bg-black/5'
                          }`}
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                        <button
                          type="button"
                          onClick={async () => {
                            await api.deleteShare(s.token);
                            setShares((prev) => prev.filter((x) => x.token !== s.token));
                          }}
                          title="撤回此链接"
                          className="rounded-xl p-1.5 text-red-500 hover:bg-red-500/10"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Export Tools */}
          <div className="border-t border-black/6 pt-4 dark:border-white/10">
            <div className="mb-2.5 text-xs font-semibold">离线导出与发朋友圈存档</div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleExportMd}
                className={`flex items-center justify-center gap-2 rounded-2xl border py-2.5 text-xs font-medium transition ${
                  dark
                    ? 'border-white/15 bg-white/6 hover:bg-white/12'
                    : 'border-black/10 bg-white hover:bg-zinc-50'
                }`}
              >
                <Download className="h-4 w-4 text-blue-500" />
                <span>导出 Markdown 行程单</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenPoster();
                }}
                className={`flex items-center justify-center gap-2 rounded-2xl border py-2.5 text-xs font-medium transition ${
                  dark
                    ? 'border-white/15 bg-white/6 hover:bg-white/12'
                    : 'border-black/10 bg-white hover:bg-zinc-50'
                }`}
              >
                <FileImage className="h-4 w-4 text-emerald-500" />
                <span>打开高颜值旅行海报工坊（PNG）</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
