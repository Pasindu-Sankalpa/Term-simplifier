import { useMemo, useRef, useState, useEffect } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ArrowUpDown, Ellipsis, GripVertical, House, Info, LogIn, LogOut, Moon, PanelLeft, PanelLeftClose, Pencil, Search, Settings, SquarePen, Sun, Trash2 } from 'lucide-react';
import type { ConversationSummary, SortMode } from '@shared/types';
import { useApp, sortConversations } from '@/store/app';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DropdownMenu, DropdownMenuCheckItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/primitives';
import { CloudStatus } from './CloudStatus';
import { GradeBadge } from '@/components/analysis/bits';

export function Logo({ className }: { className?: string }) {
  return (
    <div className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-400 to-teal-600 shadow-md shadow-emerald-900/30', className)}>
      <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="white" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 12.5l4 4L18 8" />
      </svg>
    </div>
  );
}

const SORTS: { mode: SortMode; label: string }[] = [
  { mode: 'updated', label: 'Last Updated' },
  { mode: 'alphabetical', label: 'Alphabetical' },
  { mode: 'manual', label: 'Manual' },
];

/** width: expanded width in px (set by dragging its divider); resizing: follow the pointer without animating. */
export function Sidebar({ width, resizing }: { width: number; resizing: boolean }) {
  const app = useApp();
  const { sidebarCollapsed: collapsed, toggleSidebar, conversations, prefs, user } = app;
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<ConversationSummary | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const sorted = useMemo(() => sortConversations(conversations, prefs), [conversations, prefs]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter((c) => [c.title, c.companyName, c.documentTitle].some((v) => v?.toLowerCase().includes(q)));
  }, [sorted, query]);

  const manual = prefs.conversationSortMode === 'manual' && !query;
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const ids = sorted.map((c) => c.id);
    app.setManualOrder(arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))));
  };

  // Flips what's on screen (from "system" too) to the opposite, explicit theme.
  const toggleTheme = () => app.setTheme(app.resolvedTheme === 'dark' ? 'light' : 'dark');

  return (
    <motion.aside
      animate={{ width: collapsed ? 64 : width }}
      transition={resizing ? { duration: 0 } : { type: 'spring', stiffness: 400, damping: 40 }}
      className="relative z-20 flex h-full shrink-0 flex-col overflow-hidden border-r bg-sidebar"
    >
      {/* Header: logo + collapse. One 36px row in both states so the items below never shift vertically. */}
      <div className={cn('mt-3 flex h-9 shrink-0 items-center gap-1 px-3', collapsed && 'justify-center px-0')}>
        {!collapsed && (
          <button onClick={() => navigate('/')} className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg px-1 text-left">
            <Logo className="size-7" />
            <span className="truncate text-[15px] font-semibold tracking-tight">{app.config?.appName ?? 'Terms Simplifier'}</span>
          </button>
        )}
        <Button variant="ghost" size={collapsed ? 'icon' : 'icon-sm'} onClick={toggleSidebar} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} className="text-muted-foreground">
          {collapsed ? <PanelLeft /> : <PanelLeftClose />}
        </Button>
      </div>

      {/* Search */}
      <div className={cn('mt-3 h-9 shrink-0 px-3', collapsed && 'flex justify-center px-0')}>
        {collapsed ? (
          <Button variant="ghost" size="icon" title="Search" onClick={() => { toggleSidebar(); setTimeout(() => searchRef.current?.focus(), 250); }} className="text-muted-foreground">
            <Search />
          </Button>
        ) : (
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search conversations"
              className="h-9 w-full rounded-lg border border-transparent bg-muted/70 pl-8 pr-3 text-sm outline-none transition placeholder:text-muted-foreground focus:border-primary/40 focus:bg-transparent"
            />
          </div>
        )}
      </div>

      {/* Nav */}
      <nav className={cn('mt-3 flex shrink-0 flex-col gap-0.5 px-2', collapsed && 'items-center')}>
        <NavItem to="/" icon={<House />} label="Home" collapsed={collapsed} end />
        <NavItem to="/new" icon={<SquarePen />} label="New Analyze" collapsed={collapsed} />
      </nav>

      {/* Recents */}
      {!collapsed && (
        <div className="mt-4 flex min-h-0 flex-1 flex-col">
          <div className="flex items-center justify-between px-4 pb-1">
            <span className="text-xs font-medium text-muted-foreground">Recents</span>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="rounded-md p-1 text-muted-foreground transition hover:bg-accent hover:text-foreground" title="Sort recents">
                  <ArrowUpDown className="size-3.5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>Sort by</DropdownMenuLabel>
                {SORTS.map((s) => (
                  <DropdownMenuCheckItem key={s.mode} checked={prefs.conversationSortMode === s.mode} onSelect={() => app.setSortMode(s.mode)}>
                    {s.label}
                  </DropdownMenuCheckItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-2 pb-2">
            {app.conversationsLoading && !conversations.length ? (
              <div className="space-y-1.5 px-2 pt-1">{[0, 1, 2, 3].map((i) => <div key={i} className="h-7 animate-pulse rounded-md bg-muted/60" />)}</div>
            ) : filtered.length === 0 ? (
              <p className="px-2 py-3 text-xs text-muted-foreground">{query ? 'No matching conversations.' : 'Your analyzed documents will appear here.'}</p>
            ) : (
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
                <SortableContext items={filtered.map((c) => c.id)} strategy={verticalListSortingStrategy}>
                  {filtered.map((c) => (
                    <RecentItem
                      key={c.id}
                      conv={c}
                      draggable={manual}
                      renaming={renaming === c.id}
                      onRename={() => setRenaming(c.id)}
                      onRenameDone={(title) => {
                        setRenaming(null);
                        if (title && title !== c.title) void app.renameConversation(c.id, title);
                      }}
                      onDelete={() => setDeleting(c)}
                    />
                  ))}
                </SortableContext>
              </DndContext>
            )}
          </div>
        </div>
      )}
      {collapsed && <div className="flex-1" />}

      {/* Footer */}
      <div className={cn('border-t p-2', collapsed && 'flex flex-col items-center gap-1')}>
        {collapsed ? (
          <>
            <Button variant="ghost" size="icon" onClick={() => app.setInfoOpen(true)} title="Info" aria-label="Info" className="text-muted-foreground"><Info /></Button>
            <Button variant="ghost" size="icon" onClick={toggleTheme} title="Toggle theme" className="text-muted-foreground">{app.resolvedTheme === 'dark' ? <Sun /> : <Moon />}</Button>
            <CloudStatus compact side="right" />
            <Button variant="ghost" size="icon" onClick={() => app.setSettingsOpen(true)} title="Settings" className="text-muted-foreground"><Settings /></Button>
            <Avatar onClick={() => (user ? app.setSettingsOpen(true) : app.setSignInOpen(true))} />
          </>
        ) : (
          <div className="flex items-center gap-1">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg p-1.5 text-left transition hover:bg-accent">
                  <Avatar />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{user?.name ?? 'Guest'}</div>
                    {!user && <div className="truncate text-[11px] text-muted-foreground">Not signed in</div>}
                  </div>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" side="top" className="w-60">
                {user ? (
                  <>
                    <DropdownMenuLabel>{user.email}</DropdownMenuLabel>
                    <DropdownMenuItem onSelect={() => app.setInfoOpen(true)}><Info />Info</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => app.setSettingsOpen(true)}><Settings />Settings</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void app.signOut()}><LogOut />Sign out</DropdownMenuItem>
                  </>
                ) : (
                  <>
                    <DropdownMenuItem onSelect={() => app.setInfoOpen(true)}><Info />Info</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => app.setSettingsOpen(true)}><Settings />Settings</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => app.signIn()}><LogIn />Sign in with Google</DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            <CloudStatus side="top" />
            <Button variant="ghost" size="icon-sm" onClick={toggleTheme} title="Toggle theme" className="text-muted-foreground">{app.resolvedTheme === 'dark' ? <Sun /> : <Moon />}</Button>
            {user ? (
              <Button variant="ghost" size="icon-sm" onClick={() => void app.signOut()} title="Sign out" className="text-muted-foreground"><LogOut /></Button>
            ) : (
              <Button variant="ghost" size="icon-sm" onClick={() => app.setSignInOpen(true)} title="Sign in" className="text-muted-foreground"><LogIn /></Button>
            )}
          </div>
        )}
      </div>

      <Dialog open={Boolean(deleting)} onOpenChange={(o) => !o && setDeleting(null)} title="Delete conversation?" description={`"${deleting?.title}" and its analysis, chat history and PDF will be permanently deleted.`}>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDeleting(null)}>Cancel</Button>
          <Button
            variant="destructive"
            onClick={() => {
              const id = deleting!.id;
              setDeleting(null);
              void app.deleteConversation(id);
              if (location.pathname.startsWith(`/c/${id}`)) navigate('/');
            }}
          >
            Delete
          </Button>
        </div>
      </Dialog>
    </motion.aside>
  );
}

function Avatar({ onClick }: { onClick?: () => void }) {
  const user = useApp((s) => s.user);
  const [failed, setFailed] = useState(false);
  const inner = user?.profileImage && !failed ? (
    <img src={user.profileImage} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="size-8 rounded-full object-cover" />
  ) : (
    <div className="flex size-8 items-center justify-center rounded-full bg-gradient-to-br from-slate-500 to-slate-700 text-xs font-semibold text-white">{user?.name?.[0]?.toUpperCase() ?? 'G'}</div>
  );
  return onClick ? <button onClick={onClick} title={user?.name ?? 'Sign in'}>{inner}</button> : inner;
}

function NavItem({ to, icon, label, collapsed, end }: { to: string; icon: React.ReactNode; label: string; collapsed: boolean; end?: boolean }) {
  return (
    <NavLink
      to={to}
      end={end}
      title={label}
      className={({ isActive }) =>
        cn(
          'flex items-center gap-2.5 rounded-lg text-sm transition [&_svg]:size-[18px]',
          collapsed ? 'size-9 justify-center' : 'h-9 px-2.5',
          isActive ? 'bg-accent font-medium text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
        )
      }
    >
      {icon}
      {!collapsed && label}
    </NavLink>
  );
}

function RecentItem({ conv, draggable, renaming, onRename, onRenameDone, onDelete }: {
  conv: ConversationSummary; draggable: boolean; renaming: boolean; onRename: () => void; onRenameDone: (title: string) => void; onDelete: () => void;
}) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const active = pathname.startsWith(`/c/${conv.id}`);
  const [menuOpen, setMenuOpen] = useState(false);
  const [title, setTitle] = useState(conv.title);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: conv.id, disabled: !draggable || renaming });
  useEffect(() => setTitle(conv.title), [conv.title, renaming]);

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      {...attributes}
      {...(draggable ? listeners : {})}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenuOpen(true);
      }}
      className={cn(
        'group relative flex h-9 items-center gap-1 rounded-lg pl-2 pr-1 text-sm transition',
        active ? 'bg-accent text-foreground' : 'text-foreground/80 hover:bg-accent/60',
        isDragging && 'z-10 bg-accent shadow-lg',
      )}
    >
      {draggable && <GripVertical className="size-3.5 shrink-0 cursor-grab text-muted-foreground/60 opacity-0 transition group-hover:opacity-100" />}
      {renaming ? (
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => onRenameDone(title.trim())}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onRenameDone(title.trim());
            if (e.key === 'Escape') onRenameDone('');
          }}
          className="h-7 min-w-0 flex-1 rounded-md border border-primary/50 bg-background px-1.5 text-sm outline-none"
        />
      ) : (
        <button onClick={() => navigate(`/c/${conv.id}`)} className="flex min-w-0 flex-1 items-center gap-2 text-left" title={`${conv.title} · ${conv.documentTitle}`}>
          <span className="truncate">{conv.title}</span>
        </button>
      )}
      {!renaming && <GradeBadge grade={conv.grade} size="sm" className="h-4 px-1 text-[9px] opacity-80 [&]:shadow-none" />}
      {!renaming && (
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger asChild>
            <button className={cn('rounded-md p-1 text-muted-foreground opacity-0 outline-none transition-opacity hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-primary/50 group-hover:opacity-100', menuOpen && 'opacity-100')} title="More">
              <Ellipsis className="size-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem onSelect={onRename}><Pencil />Rename</DropdownMenuItem>
            <DropdownMenuItem onSelect={onDelete} className="text-bad data-[highlighted]:bg-bad/10"><Trash2 />Delete</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
