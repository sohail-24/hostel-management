export type PortalRole = 'student' | 'hostel-admin' | 'super-master';

export interface PortalNavItem {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
}

export interface PortalConfig {
  id: PortalRole;
  title: string;
  loginLabel: string;
  shortLabel: string;
  audienceLabel: string;
  responsiveStrategy: string;
  summary: string;
  loginPath: string;
  workspacePath: string;
  identifierLabel: string;
  identifierPlaceholder: string;
  accentBadgeClass: string;
  accentIconBgClass: string;
  accentButtonClass: string;
  accentRingClass: string;
  accentActiveNavClass: string;
  plannedModules: PortalNavItem[];
}
