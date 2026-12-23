import {
  LayoutDashboard,
  CalendarDays,
  Users,
  Wallet,
  CalendarRange,
  Library,
  Settings2,
  UserPlus,
  type LucideIcon,
} from 'lucide-react';

export interface TeamPageDef {
  path: string;
  label: string;
  title: string;
  subtitle: string;
  icon: LucideIcon;
}

export const TEAM_PAGES: TeamPageDef[] = [
  {
    path: '/team/onboarding',
    label: 'Onboarding',
    title: 'Team Onboarding',
    subtitle: 'Set up your team profile so the agency can approve and assign your role.',
    icon: UserPlus,
  },
  {
    path: '/team/dashboard',
    label: 'Dashboard',
    title: 'Team Dashboard',
    subtitle: 'Your shift overview, assigned models & pending tasks at a glance.',
    icon: LayoutDashboard,
  },
  {
    path: '/team/schedule',
    label: 'My Shifts & Schedule',
    title: 'My Shifts & Schedule',
    subtitle: 'Your assigned duty blocks and upcoming shifts.',
    icon: CalendarDays,
  },
  {
    path: '/team/models',
    label: 'Assigned Models',
    title: 'Assigned Models',
    subtitle: 'The creators you are dedicated to support.',
    icon: Users,
  },
  {
    path: '/team/payouts',
    label: 'My Earnings & Payouts',
    title: 'My Earnings & Payouts',
    subtitle: 'Your earnings history and payout status.',
    icon: Wallet,
  },
  {
    path: '/team/meetings',
    label: 'Meetings',
    title: 'Meetings',
    subtitle: 'Team syncs, strategy calls & check-ins.',
    icon: CalendarRange,
  },
  {
    path: '/team/resources',
    label: 'Resource Library',
    title: 'Resource Library',
    subtitle: 'Guides, scripts & reference material for the team.',
    icon: Library,
  },
  {
    path: '/team/settings',
    label: 'Settings',
    title: 'Settings',
    subtitle: 'Your team profile, availability & preferences.',
    icon: Settings2,
  },
];
