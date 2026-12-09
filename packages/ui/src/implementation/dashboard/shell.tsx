import { useState, type ReactNode } from "react";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import {
  BookOpen01Icon,
  ComputerIcon,
  Menu01Icon,
  Message01Icon,
  Moon02Icon,
  SidebarLeft01Icon,
  StarIcon,
  Sun03Icon,
} from "@hugeicons/core-free-icons";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "../components/dialog.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "../components/dropdown-menu.tsx";
import { useMediaQuery } from "../hooks/media-query.ts";
import { useTheme } from "../hooks/theme.ts";
import { isTheme, type Theme } from "../../contracts/theme.ts";

export const issuesUrl = "https://github.com/UsefulSoftwareCo/executor/issues";

const resources = (docsUrl: string) =>
  [
    { label: "Docs", href: docsUrl, icon: BookOpen01Icon },
    { label: "Feedback", href: issuesUrl, icon: Message01Icon },
    {
      label: "Star on GitHub",
      href: "https://github.com/UsefulSoftwareCo/executor",
      icon: StarIcon,
    },
  ] as const;

const mediumViewport = "(min-width: 741px) and (max-width: 1000px)";

const navigationClass =
  "[&_nav]:grid [&_nav]:gap-0.5 [&_nav_a]:flex [&_nav_a]:items-center [&_nav_a]:py-[6px] [&_nav_a]:px-[8px] [&_nav_a]:gap-2 [&_nav_a]:rounded-[6px] [&_nav_a]:text-[13px] [&_nav_a]:font-medium [&_nav_a]:text-muted-foreground [&_nav_a.active]:bg-accent [&_nav_a.active]:text-foreground [&_nav_a:hover]:bg-accent [&_nav_a:hover]:text-foreground [&_nav_a_>_span]:ml-auto [&_nav_a_>_span]:text-muted-foreground [&_nav_a_>_span]:font-mono [&_nav_a_>_span]:text-[11px] [&_nav_a_>_span]:font-normal";

const collapsedClass =
  "[&_.sidebar-header]:justify-center [&_.wordmark]:hidden [&_nav_a]:justify-center [&_nav_a]:gap-0! [&_nav_a]:px-0! [&_nav_a]:h-9 [&_nav_a]:text-[0px]! [&_nav_a_>_span]:hidden [&_.sidebar-resource-links]:items-center [&_.sidebar-resource-links]:px-0 [&_.sidebar-resource-links_a]:w-full [&_.sidebar-resource-links_a]:justify-center [&_.sidebar-resource-links_a]:min-h-8 [&_.sidebar-resource-links_a_>_span]:hidden [&_.sidebar-resource-links_button]:w-full [&_.sidebar-resource-links_button]:justify-center [&_.sidebar-resource-links_button]:min-h-8 [&_.sidebar-resource-links_button_>_span]:hidden [&_.hosted-identity]:px-0 [&_.organization-trigger]:justify-center [&_.organization-trigger]:px-0 [&_.organization-name]:hidden [&_.organization-chevron]:hidden [&_.session-menu]:justify-center [&_.session-menu]:px-0 [&_.session-name]:hidden [&_.sidebar-version]:hidden";

const insetTitlebarHeaderClass =
  "[[data-desktop-titlebar]_&]:min-h-[var(--desktop-titlebar-height)] [[data-desktop-titlebar]_&]:justify-center [[data-desktop-titlebar]_&]:-mx-[8px] [[data-desktop-titlebar]_&]:pl-[var(--desktop-controls-end)] [[data-desktop-titlebar]_&]:pr-[5px] [[data-desktop-titlebar]_&]:max-[1000px]:pr-0 [[data-desktop-titlebar]_&_.wordmark>span]:truncate [[data-desktop-titlebar]_&]:[-webkit-app-region:drag] [[data-desktop-titlebar]_&>*]:[-webkit-app-region:no-drag]";

const insetTitlebarCollapsedHeaderClass =
  "[[data-desktop-titlebar]_&]:pt-[var(--desktop-controls-bottom)] [[data-desktop-titlebar]_&]:[-webkit-app-region:drag] [[data-desktop-titlebar]_&>*]:[-webkit-app-region:no-drag]";

const insetTitlebarStripClass =
  "hidden [[data-desktop-titlebar]_&]:block shrink-0 h-3 max-[740px]:h-[var(--desktop-controls-bottom)] [-webkit-app-region:drag]";

const themes = [
  { value: "system", label: "System", icon: ComputerIcon },
  { value: "light", label: "Light", icon: Sun03Icon },
  { value: "dark", label: "Dark", icon: Moon02Icon },
] as const satisfies readonly {
  readonly value: Theme;
  readonly label: string;
  readonly icon: unknown;
}[];

function ThemeMenu() {
  const [theme, setTheme] = useTheme();
  const current = themes.find((option) => option.value === theme) ?? themes[0];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="theme-menu-trigger hover:text-foreground" title="Theme">
          <HugeiconsIcon icon={current.icon} strokeWidth={2} size={13} aria-hidden />
          <span>Theme</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className="w-44 max-w-[calc(100vw-24px)] rounded-lg p-0 shadow-[0_8px_24px_#0003]"
        side="top"
        sideOffset={6}
        align="start"
        collisionPadding={12}
        aria-label="Theme"
        loop
      >
        <DropdownMenuRadioGroup
          className="p-[5px]"
          value={theme}
          onValueChange={(value) => {
            if (isTheme(value)) setTheme(value);
          }}
        >
          {themes.map(({ value, label, icon }) => (
            <DropdownMenuRadioItem
              key={value}
              value={value}
              className="min-h-[38px] cursor-pointer py-1.5 pr-8 pl-2 text-[13px] [&>[data-slot=dropdown-menu-item-indicator]]:right-2 [&>[data-slot=dropdown-menu-item-indicator]]:left-auto"
            >
              <HugeiconsIcon icon={icon} strokeWidth={2} size={16} aria-hidden />
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ResourceLinks({
  docsUrl,
  support,
}: {
  readonly docsUrl: string;
  readonly support: ReactNode;
}) {
  return (
    <div className="sidebar-resource-links flex flex-col items-start gap-0.5 [padding:0_10px_8px] [&_a]:inline-flex [&_a]:items-center [&_a]:gap-1.5 [&_a]:text-[11px] [&_a]:min-h-6 [&_button]:inline-flex [&_button]:items-center [&_button]:gap-1.5 [&_button]:text-[11px] [&_button]:min-h-6 max-[740px]:[padding:4px_8px_8px] max-[740px]:[&_a]:min-h-10 max-[740px]:[&_a]:text-[13px] max-[740px]:[&_a]:gap-2 max-[740px]:[&_button]:min-h-10 max-[740px]:[&_button]:text-[13px] max-[740px]:[&_button]:gap-2">
      {resources(docsUrl).map(({ label, href, icon }) => (
        <a key={href} href={href} target="_blank" rel="noopener noreferrer" title={label}>
          <HugeiconsIcon icon={icon} strokeWidth={2} size={13} aria-hidden />
          <span>{label}</span>
        </a>
      ))}
      {support}
      <ThemeMenu />
    </div>
  );
}

export function DashboardShell({
  docsUrl,
  brand,
  navigation,
  banner,
  support,
  notice,
  noticeMark,
  news,
  footer,
  children,
}: {
  readonly docsUrl: string;
  readonly brand: ReactNode;
  readonly navigation: ReactNode;
  readonly banner?: ReactNode;
  readonly support?: ReactNode;
  readonly notice?: ReactNode;
  readonly noticeMark?:
    | {
        readonly label: string;
        readonly icon: IconSvgElement;
        readonly dot: boolean;
      }
    | undefined;
  readonly news?: ReactNode;
  readonly footer?: ReactNode;
  readonly children: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const medium = useMediaQuery(mediumViewport);
  const [mediumCollapsed, setMediumCollapsed] = useState(true);
  const collapsed = medium && mediumCollapsed;
  const block = notice ? notice : news ? news : null;
  const links = (sheet: boolean) =>
    notice && (sheet || !collapsed) ? null : <ResourceLinks docsUrl={docsUrl} support={support} />;
  const railBlock = collapsed ? null : block;
  const railMark = collapsed && notice ? noticeMark : undefined;
  return (
    <div
      className={`shell grid h-dvh max-[740px]:grid-cols-1 ${banner ? "grid-rows-[auto_minmax(0,_1fr)]" : "max-[740px]:grid-rows-[minmax(0,_1fr)]"} ${collapsed ? "grid-cols-[60px_minmax(0,_1fr)]" : "grid-cols-[224px_minmax(0,_1fr)] max-[1000px]:grid-cols-[190px_minmax(0,_1fr)]"}`}
    >
      <a
        className="skip-link fixed z-10 top-2 left-2 py-[8px] px-[12px] bg-background border border-border rounded-[6px] [transform:translateY(-150%)] focus:[transform:none]"
        href="#main"
      >
        Skip to content
      </a>
      {banner && <div className="col-span-full">{banner}</div>}
      <aside
        className={`sidebar flex flex-col border-r border-r-border py-0 px-[8px] min-h-0 overflow-y-auto overflow-x-hidden pointer-fine:overscroll-y-none max-[740px]:hidden ${navigationClass} ${collapsed ? collapsedClass : ""}`}
      >
        <div
          className={`sidebar-header flex items-center gap-1 min-h-12 shrink-0 ${collapsed ? insetTitlebarCollapsedHeaderClass : insetTitlebarHeaderClass}`}
        >
          {medium ? (
            <button
              type="button"
              className="sidebar-collapse-toggle flex items-center justify-center shrink-0 w-8.5 h-8.5 rounded-[6px] text-muted-foreground hover:bg-accent hover:text-foreground"
              aria-expanded={!collapsed}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              onClick={() => setMediumCollapsed((value) => !value)}
            >
              <HugeiconsIcon
                icon={SidebarLeft01Icon}
                strokeWidth={2}
                size={17}
                aria-hidden
                className={collapsed ? "rotate-180" : undefined}
              />
            </button>
          ) : (
            <span className="flex items-center justify-center shrink-0 size-8.5">
              <img src="/favicon.png" alt="" className="size-6" />
            </span>
          )}
          {brand}
        </div>
        <nav aria-label="Main navigation">{navigation}</nav>
        {railBlock && <div className="sidebar-notice mt-auto pt-4 pb-3">{railBlock}</div>}
        {railMark && (
          <div className="sidebar-notice-mark mt-auto flex justify-center pt-4 pb-2">
            <button
              type="button"
              className="relative flex items-center justify-center size-8 rounded-[6px] text-muted-foreground hover:bg-accent hover:text-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
              aria-label={railMark.label}
              title={railMark.label}
              onClick={() => setMediumCollapsed(false)}
            >
              <HugeiconsIcon icon={railMark.icon} strokeWidth={2} size={16} aria-hidden />
              {railMark.dot && (
                <span
                  className="sidebar-notice-dot absolute top-1.5 right-1.5 size-1.5 rounded-full bg-foreground"
                  aria-hidden
                />
              )}
            </button>
          </div>
        )}
        <div
          className={`sidebar-utilities ${railBlock || railMark ? "" : "mt-auto"} [padding:12px_0_16px] border-t border-t-border text-muted-foreground [&_a:hover]:text-foreground`}
        >
          {links(false)}
          {footer}
        </div>
      </aside>
      <div className="flex flex-col min-w-0 min-h-0">
        <div aria-hidden className={insetTitlebarStripClass} />
        <main
          id="main"
          className="main flex flex-col flex-1 overflow-y-auto pointer-fine:overscroll-y-none min-w-0 min-h-0 max-[740px]:pt-[env(safe-area-inset-top)]"
          tabIndex={-1}
        >
          {children}
          <div className="hidden max-[740px]:block h-20 shrink-0" aria-hidden />
        </main>
      </div>
      <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
        <DialogTrigger asChild>
          <button
            type="button"
            className="shell-menu-trigger hidden max-[740px]:inline-flex fixed left-1/2 -translate-x-1/2 bottom-[max(16px,_env(safe-area-inset-bottom))] z-40 items-center gap-2 h-11 pl-4 pr-5 rounded-full border border-border bg-background/95 backdrop-blur text-[13px] font-medium text-foreground shadow-[0_2px_5px_#00000010,0_8px_24px_#00000018]"
          >
            <HugeiconsIcon icon={Menu01Icon} strokeWidth={2} size={16} aria-hidden />
            Menu
          </button>
        </DialogTrigger>
        <DialogContent
          showCloseButton={false}
          className={`shell-menu sidebar top-auto bottom-0 left-0 translate-x-0 translate-y-0 w-full max-w-none sm:max-w-none gap-0 rounded-b-none rounded-t-[14px] border-b-0 p-[8px_8px_max(12px,_env(safe-area-inset-bottom))] max-h-[85dvh] overflow-y-auto data-[state=open]:slide-in-from-bottom-4 data-[state=closed]:slide-out-to-bottom-4 data-[state=open]:zoom-in-100 data-[state=closed]:zoom-out-100 [&_nav_a]:min-h-11 [&_nav_a]:text-[14px] [&_nav_a]:px-[10px] ${navigationClass}`}
          onClickCapture={(event) => {
            if ((event.target as Element).closest("a")) setMenuOpen(false);
          }}
        >
          <DialogTitle className="sr-only">Menu</DialogTitle>
          <div className="mx-auto mb-2 h-1 w-9 rounded-full bg-border" aria-hidden />
          <nav aria-label="Main navigation">{navigation}</nav>
          {block && <div className="sidebar-notice mt-3">{block}</div>}
          <div className="sidebar-utilities mt-3 [padding:12px_0_0] border-t border-t-border text-muted-foreground [&_a:hover]:text-foreground">
            {links(true)}
            {footer}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
