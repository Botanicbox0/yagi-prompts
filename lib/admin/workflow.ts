import type { CampaignCounts } from "@/lib/campaigns/repo";
import { brandRoomsOpen } from "@/lib/flags";

/**
 * The admin menu (docs/ADMIN.md §2.1). Primary groups reflect daily operator workflows
 * (consumer ops & inbox/payments/renders, core catalog & users, brand studio & billing).
 * Dormant / unlaunched / rare-maintenance tabs stay reachable inside a collapsible drawer so
 * every route remains one click away without cluttering the sidebar.
 */
export const ADMIN_NAV_PRIMARY_GROUPS = [
  { key: "operations", items: ["home", "inquiries", "payments", "renders"] },
  { key: "service", items: ["prompts", "promptsQc", "pricing", "users", "landingMedia", "designSystem", "screenAtlas"] },
  { key: "brands", items: ["brandWorkspace", "brandRooms", "brandStudio", "brandBilling"] },
] as const;

export const ADMIN_NAV_SECONDARY_GROUPS = [
  { key: "dormant", items: ["campaigns", "community", "contests", "funding", "payouts"] },
  { key: "system", items: ["brandNews", "accountDeletions", "risk", "subscriptions"] },
] as const;

export const ADMIN_NAV_GROUPS = [
  ...ADMIN_NAV_PRIMARY_GROUPS,
  ...ADMIN_NAV_SECONDARY_GROUPS,
] as const;

export const ADMIN_NAV_PATHS = {
  home: "/admin",
  renders: "/admin/renders",
  brandStudio: "/admin/brand-studio",
  prompts: "/admin/prompts",
  promptsQc: "/admin/prompts/qc",
  pricing: "/admin/pricing",
  community: "/admin/community",
  contests: "/admin/contests",
  brandWorkspace: "/admin/brand-workspace",
  brandRooms: "/admin/brand-rooms",
  brandBilling: "/admin/brand-billing",
  brandNews: "/admin/brand-news",
  campaigns: "/admin/campaigns",
  inquiries: "/admin/inquiries",
  funding: "/admin/funding",
  payments: "/admin/payments",
  payouts: "/admin/payouts",
  subscriptions: "/admin/subscriptions",
  users: "/admin/users",
  risk: "/admin/risk",
  // Self-serve account deletion: what the daily pass could not finish (docs/RUNBOOK-deletion.md).
  accountDeletions: "/admin/account-deletions",
  landingMedia: "/admin/landing-media",
  designSystem: "/admin/design-system",
  screenAtlas: "/admin/screen-atlas",
} as const;
export type AdminNavKey = keyof typeof ADMIN_NAV_PATHS;
export type AdminNavGroupKey = (typeof ADMIN_NAV_GROUPS)[number]["key"];

/**
 * Screens from the product TWINGS used to be (the playbook editor and its block policy). They keep
 * their routes until the founder decides their removal (docs/ADMIN.md §10-1), but no menu entry.
 */
export const ADMIN_LEGACY_KEYS = ["playbooks", "policy"] as const;
export type AdminShellKey = AdminNavKey | (typeof ADMIN_LEGACY_KEYS)[number];

export function isSecondaryAdminNav(key: AdminShellKey): boolean {
  for (const group of ADMIN_NAV_SECONDARY_GROUPS) {
    if ((group.items as readonly string[]).includes(key)) return true;
  }
  return false;
}

export const ADMIN_CHORD_SHORTCUTS: Readonly<Record<string, AdminNavKey>> = {
  h: "home",
  i: "inquiries",
  p: "payments",
  r: "renders",
  t: "prompts",
  q: "promptsQc",
  c: "pricing",
  u: "users",
  b: "brandWorkspace",
  d: "designSystem",
  a: "screenAtlas",
};

const ADMIN_KEY_TO_CHORD = new Map<AdminNavKey, string>(
  Object.entries(ADMIN_CHORD_SHORTCUTS).map(([letter, key]) => [key, `g ${letter}`]),
);

export function adminNavShortcutFor(key: AdminNavKey): string | undefined {
  return ADMIN_KEY_TO_CHORD.get(key);
}

export function visiblePrimaryNavGroups(
  env: NodeJS.ProcessEnv = process.env,
  active?: AdminShellKey,
): Array<{ key: (typeof ADMIN_NAV_PRIMARY_GROUPS)[number]["key"]; items: AdminNavKey[] }> {
  const showRooms = brandRoomsOpen(env) || active === "brandRooms";
  return ADMIN_NAV_PRIMARY_GROUPS.map((group) => ({
    key: group.key,
    items: (group.items as readonly AdminNavKey[]).filter(
      (item) => item !== "brandRooms" || showRooms,
    ),
  }));
}

export function visibleAdminNavGroups(
  env: NodeJS.ProcessEnv = process.env,
  active?: AdminShellKey,
): Array<{ key: AdminNavGroupKey; items: readonly AdminNavKey[] }> {
  return [...visiblePrimaryNavGroups(env, active), ...ADMIN_NAV_SECONDARY_GROUPS];
}

export function adminNavGroupOf(key: AdminShellKey): AdminNavGroupKey | null {
  for (const group of ADMIN_NAV_GROUPS) {
    if ((group.items as readonly string[]).includes(key)) return group.key;
  }
  return null;
}

export function campaignWorkCounts(counts: Iterable<CampaignCounts>) {
  let applicants = 0,
    posts = 0;
  for (const count of counts) {
    applicants += count.applied;
    posts += count.posted;
  }
  return { applicants, posts };
}
