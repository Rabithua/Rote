import { BotIcon } from '@/components/icons/BotIcon';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  getBotMockScenario,
  resetBotMockState,
  setBotMockScenario,
  type BotMockScenario,
} from '@/features/bots/devMock';
import { ChevronDown, ChevronUp, RotateCcw, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';

const SCENARIOS: Array<{ value: Exclude<BotMockScenario, 'off'>; label: string }> = [
  { value: 'digest', label: '7 订 · 4 未读（常驻聚合）' },
  { value: 'few', label: '4 订 · 3 未读（无聚合）' },
  { value: 'allRead', label: '7 订 · 全已读（常驻聚合）' },
  { value: 'empty', label: '0 订（仅 +）' },
  { value: 'free', label: '非 Pro（配额 0）' },
];

const QUICK_LINKS = [
  { to: '/explore', label: '探索页' },
  { to: '/biaobiao', label: '表表主页' },
  { to: '/rabithua', label: '真人主页' },
  { to: '/profile/bots', label: '我的 Bot' },
  { to: '/profile/setting', label: '设置' },
] as const;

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

  const handleScenarioChange = (next: Exclude<BotMockScenario, 'off'>) => {
    setBotMockScenario(next);
    const params = new URLSearchParams(location.search);
    params.set('botMock', next);
    window.history.replaceState(null, '', `${location.pathname}?${params.toString()}`);
    window.location.reload();
  };

  const handleReset = () => {
    resetBotMockState(scenario);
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
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setCollapsed(false)}
        className="bg-popover/95 text-popover-foreground fixed right-4 bottom-4 z-50 cursor-pointer shadow-md backdrop-blur"
      >
        <BotIcon official className="size-3.5" showTooltip={false} />
        <span className="text-xs">Mock: {scenario}</span>
        <ChevronUp className="size-3.5" />
      </Button>
    );
  }

  return (
    <div className="bg-popover/95 text-popover-foreground fixed right-4 bottom-4 z-50 w-64 space-y-2.5 rounded-lg border p-3 text-xs shadow-lg backdrop-blur">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-semibold">
          <BotIcon official className="size-3.5" showTooltip={false} />
          DEV Bot Mock
        </span>
        <div className="flex items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-6 cursor-pointer"
                onClick={handleReset}
                aria-label="重置未读"
              >
                <RotateCcw className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent sideOffset={4}>重置未读</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-6 cursor-pointer"
                onClick={() => setCollapsed(true)}
                aria-label="收起"
              >
                <ChevronDown className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent sideOffset={4}>收起</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="text-destructive hover:text-destructive size-6 cursor-pointer"
                onClick={handleDisable}
                aria-label="关闭 Mock"
              >
                <X className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent sideOffset={4}>关闭 Mock</TooltipContent>
          </Tooltip>
        </div>
      </div>

      <Select
        value={scenario}
        onValueChange={(value) => handleScenarioChange(value as Exclude<BotMockScenario, 'off'>)}
      >
        <SelectTrigger size="sm" className="w-full text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {SCENARIOS.map((item) => (
            <SelectItem key={item.value} value={item.value} className="text-xs">
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <div className="flex flex-wrap gap-1.5">
        {QUICK_LINKS.map((link) => (
          <Button
            key={link.to}
            variant={location.pathname === link.to ? 'default' : 'outline'}
            size="sm"
            className="h-6 px-2 text-xs"
            asChild
          >
            <Link to={link.to}>{link.label}</Link>
          </Button>
        ))}
      </div>
    </div>
  );
}
