import { useMemo, useState } from 'react';
import { Loader2, LogOut, Settings } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/features/auth/useAuth';

function getInitials(value: string): string {
  const parts = value.trim().split(/\s+/).filter(Boolean);

  if (parts.length === 0) {
    return 'SB';
  }

  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }

  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function UserAccountMenu() {
  const { user, profile, signOut } = useAuth();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);

  const account = useMemo(() => {
    const metadataName = user?.user_metadata?.display_name;
    const authDisplayName =
      typeof metadataName === 'string' && metadataName.trim().length > 0
        ? metadataName.trim()
        : null;

    const displayName =
      profile?.display_name?.trim() ||
      authDisplayName ||
      profile?.username ||
      user?.email?.split('@')[0] ||
      'Student';

    return {
      displayName,
      email: user?.email ?? 'Signed-in account',
      initials: getInitials(displayName),
    };
  }, [profile, user]);

  const handleSignOut = async () => {
    if (signingOut) {
      return;
    }

    setSigningOut(true);

    try {
      await signOut();
      navigate('/login', { replace: true });
    } catch {
      setSigningOut(false);
      toast.error('Unable to sign out. Check your connection and try again.');
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="group rounded-full hover:bg-transparent active:bg-transparent"
          aria-label="Open account menu"
        >
          <span aria-hidden="true" data-initials={account.initials}
            className="grid size-8 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary before:content-[attr(data-initials)] group-hover:bg-primary/20 group-data-[state=open]:bg-primary/20" />
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="w-72 max-w-[calc(100vw-1.5rem)]">
        <DropdownMenuLabel className="flex items-center gap-3 py-2.5 font-normal">
          <Avatar className="size-10" aria-hidden>
            <AvatarFallback className="bg-primary/10 text-sm font-semibold text-primary">
              {account.initials}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 leading-snug">
            <p className="truncate text-sm font-semibold text-foreground" title={account.displayName}>
              {account.displayName}
            </p>
            <p className="truncate text-xs text-muted-foreground" title={account.email}>
              {account.email}
            </p>
          </div>
        </DropdownMenuLabel>

        <DropdownMenuSeparator />

        <DropdownMenuItem onSelect={() => navigate('/settings')}>
          <Settings aria-hidden className="text-muted-foreground" />
          Settings
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        <DropdownMenuItem
          disabled={signingOut}
          onSelect={() => {
            void handleSignOut();
          }}
          className="text-destructive focus:bg-destructive/10 focus:text-destructive"
        >
          {signingOut ? (
            <Loader2 aria-hidden className="animate-spin" />
          ) : (
            <LogOut aria-hidden />
          )}
          {signingOut ? 'Signing out…' : 'Sign out'}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
