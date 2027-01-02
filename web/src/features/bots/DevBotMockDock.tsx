import {
  getBotMockScenario,
  resetBotMockState,
  setBotMockScenario,
  type BotMockScenario,
} from '@/features/bots/devMock';
import { BotIcon } from '@/components/icons/BotIcon';
import { ChevronDown, ChevronUp, RotateCcw, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { mutate } from 'swr';

const SCENARIOS: Array<{ value: Exclude<BotMockScenario, 'off'>; label: string }> = [
  { value: 'digest', label: '7 订 · 4 未读（未读汇总）' },
  { value: 'few', label: '4 订 · 3 未读' },
  { value: 'allRead', label: '7 订 · 全已读' },
  { value: 'empty', label: '0 订（仅 +）' },
  { value: 'free', label: '非 Pro（配额 0）' },
];

/**
 * Tiny DEV-only floating dock shown exclusively when ?botMock=... is active,
 * allowing instant scenario switching directly on the real Rote Web pages
 * without altering any page layout or design language.
 */
export default function DevBotMockDock() {
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const scenario = getBotMockScenario();

  if (!import.meta.env.DEV || scenario === 'off') {
    return null;
  }

  const revalidateAll = () => {
    void mutate(() => true, undefined, { revalidate: true });
  };

  const handleScenarioChange = (next: Exclude<BotMockScenario, 'off'>) => {
    setBotMockScenario(next);
    const params = new URLSearchParams(location.search);
    params.set('botMock', next);
    window.history.replaceState(null, '', `${location.pathname}?${params.toString()}`);
    revalidateAll();
    window.location.reload();
  };

  const handleReset = () => {
    resetBotMockState(scenario);
    revalidateAll();
    window.location.reload();
  };

  const handleDisable = () => {
    setBotMockScenario('off');
    const params = new URLSearchParams(location.search);
    params.delete('botMock');
    const nextSearch = params.toString();
    window.location.href = `${location.pathname}${nextSearch ? `?${nextSearch}` : ''}`;
  };

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={() => setCollapsed(false)}
        className="bg-background/95 text-foreground fixed right-4 bottom-4 z-50 flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium shadow-md backdrop-blur"
      >
        <BotIcon official className="size-3.5" showTooltip={false} />
        <span>Mock: {scenario}</span>
        <ChevronUp className="size-3.5" />
      </button>
    );
  }

  return (
    <div className="bg-background/95 text-foreground fixed right-4 bottom-4 z-50 w-64 rounded-md border p-3 text-xs shadow-lg backdrop-blur">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-semibold">
          <BotIcon official className="size-3.5" showTooltip={false} />
          DEV Bot Mock
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleReset}
            title="重置未读"
            className="hover:bg-muted cursor-pointer rounded p-1"
          >
            <RotateCcw className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            title="收起"
            className="hover:bg-muted cursor-pointer rounded p-1"
          >
            <ChevronDown className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={handleDisable}
            title="关闭 Mock"
            className="hover:bg-muted text-destructive cursor-pointer rounded p-1"
          >
            <X className="size-3.5" />
          </button>
        </div>
      </div>

      <select
        value={scenario}
        onChange={(e) => handleScenarioChange(e.target.value as Exclude<BotMockScenario, 'off'>)}
        className="bg-background mb-2 w-full rounded border px-2 py-1 text-xs"
      >
        {SCENARIOS.map((item) => (
          <option key={item.value} value={item.value}>
            {item.label}
          </option>
        ))}
      </select>

      <div className="flex flex-wrap gap-1.5">
        {[
          { to: '/explore', label: '探索页' },
          { to: '/biaobiao', label: '表表主页' },
          { to: '/rabithua', label: '真人主页' },
          { to: '/profile/bots', label: '我的 Bot' },
          { to: '/profile/setting', label: '设置' },
        ].map((link) => (
          <Link
            key={link.to}
            to={link.to}
            className={`rounded border px-2 py-0.5 text-[11px] transition-colors ${
              location.pathname === link.to
                ? 'bg-foreground text-background border-foreground'
                : 'hover:bg-muted'
            }`}
          >
            {link.label}
          </Link>
        ))}
      </div>
    </div>
  );
}
