/**
 * Sidebar items per role, grouped under short headings. Only screens the
 * role may open are listed (the server checks every request again).
 */
import { DatabaseBackup, Inbox, BarChart3, CalendarHeart, BellRing, ClipboardList, Droplets, FilePlus2, HeartPulse, History, Megaphone, ListChecks, Package, Search, Hospital, LayoutDashboard, Settings, UserSearch, Users, type LucideIcon } from 'lucide-react';
import type { RoleCode } from '@bbms/shared';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  roles?: RoleCode[];
  /** Heading the item is listed under in the sidebar. */
  group: NavGroup;
}

export type NavGroup = 'Overview' | 'Donating' | 'Blood bank' | 'Requests' | 'Outreach' | 'Administration';
export const NAV_GROUPS: NavGroup[] = ['Overview', 'Donating', 'Requests', 'Blood bank', 'Outreach', 'Administration'];

export const NAV_ITEMS: NavItem[] = [
  { to: '/app', label: 'Dashboard', icon: LayoutDashboard, group: 'Overview' },
  { to: '/app/donor/profile', label: 'My donor profile', icon: HeartPulse, roles: ['DONOR'], group: 'Donating' },
  { to: '/app/donor/donations', label: 'My donations', icon: History, roles: ['DONOR'], group: 'Donating' },
  { to: '/app/donor/alerts', label: 'Donation requests', icon: BellRing, roles: ['DONOR'], group: 'Donating' },
  { to: '/app/donors', label: 'Donors', icon: UserSearch, roles: ['BB_STAFF', 'BB_ADMIN'], group: 'Blood bank' },
  { to: '/app/donations', label: 'Donations', icon: Droplets, roles: ['BB_STAFF', 'BB_ADMIN'], group: 'Blood bank' },
  { to: '/app/inventory', label: 'Inventory', icon: Package, roles: ['BB_STAFF', 'BB_ADMIN'], group: 'Blood bank' },
  { to: '/app/request-blood', label: 'Request blood', icon: FilePlus2, roles: ['PATIENT', 'HOSPITAL_STAFF'], group: 'Requests' },
  { to: '/app/requests', label: 'My requests', icon: ListChecks, roles: ['PATIENT', 'HOSPITAL_STAFF'], group: 'Requests' },
  { to: '/app/requests', label: 'Blood requests', icon: ListChecks, roles: ['BB_STAFF', 'BB_ADMIN'], group: 'Requests' },
  { to: '/app/donor-alerts', label: 'Donor alerts', icon: Megaphone, roles: ['BB_STAFF', 'BB_ADMIN'], group: 'Outreach' },
  { to: '/app/reports', label: 'Reports', icon: BarChart3, roles: ['BB_ADMIN'], group: 'Overview' },
  { to: '/app/camps', label: 'Donation camps', icon: CalendarHeart, roles: ['BB_STAFF', 'BB_ADMIN'], group: 'Outreach' },
  { to: '/app/availability', label: 'Search availability', icon: Search, group: 'Requests' },
  { to: '/app/messages', label: 'Messages', icon: Inbox, roles: ['SYS_ADMIN', 'BB_ADMIN'], group: 'Outreach' },
  { to: '/app/admin/users', label: 'Users', icon: Users, roles: ['SYS_ADMIN'], group: 'Administration' },
  { to: '/app/admin/hospitals', label: 'Hospitals', icon: Hospital, roles: ['SYS_ADMIN'], group: 'Administration' },
  { to: '/app/admin/settings', label: 'Settings', icon: Settings, roles: ['SYS_ADMIN'], group: 'Administration' },
  { to: '/app/admin/backups', label: 'Backups', icon: DatabaseBackup, roles: ['SYS_ADMIN'], group: 'Administration' },
  { to: '/app/admin/audit', label: 'Audit log', icon: ClipboardList, roles: ['SYS_ADMIN'], group: 'Administration' },
];

export const navFor = (role: RoleCode) => NAV_ITEMS.filter((i) => !i.roles || i.roles.includes(role));

/**
 * Quick actions on the dashboard: the most common tasks of each role, with
 * the SRS requirement they belong to (EXT-xx = extensions beyond the SRS).
 */
export interface QuickAction {
  to: string;
  title: string;
  text: string;
  icon: LucideIcon;
  req: string;
}

export const QUICK_ACTIONS: Record<RoleCode, QuickAction[]> = {
  SYS_ADMIN: [
    { to: '/app/admin/users', title: 'Manage users', text: 'Create staff accounts, change roles, deactivate users.', icon: Users, req: 'FR-17' },
    { to: '/app/admin/backups', title: 'Backups', text: 'Daily automatic backups, checks and restore.', icon: DatabaseBackup, req: 'NFR-06' },
    { to: '/app/admin/settings', title: 'Settings', text: 'Eligibility, expiry, security and backup schedule.', icon: Settings, req: 'FR-04, FR-12' },
    { to: '/app/messages', title: 'Messages', text: 'Questions sent from the website Contact page.', icon: Inbox, req: 'Website' },
    { to: '/app/admin/audit', title: 'Audit log', text: 'Who did what, to which record, and when.', icon: ClipboardList, req: 'FR-17' },
  ],
  BB_ADMIN: [
    { to: '/app/requests', title: 'Blood requests', text: 'Approve, reject and issue requests by urgency.', icon: ListChecks, req: 'FR-09' },
    { to: '/app/inventory', title: 'Inventory', text: 'Stock by group, units and expiry alerts.', icon: Package, req: 'FR-06, FR-12' },
    { to: '/app/donor-alerts/new', title: 'Alert donors', text: 'Find matching eligible donors and notify them.', icon: Megaphone, req: 'FR-11' },
    { to: '/app/reports', title: 'Reports', text: 'Stock, donations, requests, wastage; export PDF.', icon: BarChart3, req: 'FR-15' },
    { to: '/app/camps', title: 'Donation camps', text: 'Plan camps where stock is short.', icon: CalendarHeart, req: 'FR-16' },
    { to: '/app/messages', title: 'Messages', text: 'Questions sent from the website Contact page.', icon: Inbox, req: 'Website' },
  ],
  BB_STAFF: [
    { to: '/app/donations/new', title: 'Record donation', text: 'Screening result and new blood unit.', icon: Droplets, req: 'FR-05' },
    { to: '/app/donors', title: 'Search donors', text: 'Find donors and check eligibility.', icon: UserSearch, req: 'FR-03, FR-04' },
    { to: '/app/requests', title: 'Blood requests', text: 'Approve requests and issue blood.', icon: ListChecks, req: 'FR-09' },
    { to: '/app/inventory', title: 'Inventory', text: 'Stock by group, units and expiry alerts.', icon: Package, req: 'FR-06, FR-12' },
    { to: '/app/donor-alerts/new', title: 'Alert donors', text: 'Find matching eligible donors and notify them.', icon: Megaphone, req: 'FR-11' },
  ],
  HOSPITAL_STAFF: [
    { to: '/app/request-blood', title: 'Request blood', text: 'Submit a Critical, Urgent or Normal request.', icon: FilePlus2, req: 'FR-07' },
    { to: '/app/requests', title: 'Track requests', text: 'Status and units issued for each request.', icon: ListChecks, req: 'FR-08' },
    { to: '/app/availability', title: 'Search availability', text: 'Compatible units in stock right now.', icon: Search, req: 'FR-10' },
  ],
  PATIENT: [
    { to: '/app/request-blood', title: 'Request blood', text: 'Submit a request for a patient.', icon: FilePlus2, req: 'FR-07' },
    { to: '/app/requests', title: 'My requests', text: 'Track status and units received.', icon: ListChecks, req: 'FR-08' },
    { to: '/app/availability', title: 'Search availability', text: 'Compatible units in stock right now.', icon: Search, req: 'FR-10' },
  ],
  DONOR: [
    { to: '/app/donor/profile', title: 'My donor profile', text: 'Your details, eligibility and next date.', icon: HeartPulse, req: 'FR-03, FR-04' },
    { to: '/app/donor/donations', title: 'My donations', text: 'Every donation you have made.', icon: History, req: 'FR-13' },
    { to: '/app/donor/alerts', title: 'Donation requests', text: 'Accept or decline urgent requests.', icon: BellRing, req: 'FR-11' },
  ],
};
