import { getAdminIdentity } from "@/actions/admin";
import { getStore } from "@/db";
import { createStaffAccount, listStaffAccounts, setStaffActive } from "@/db/staff-accounts";
import { createStaffApi } from "@/lib/staff-api";
const api = createStaffApi({
  identity: getAdminIdentity, list: () => listStaffAccounts(getStore()),
  create: (profile, hash) => createStaffAccount(getStore(), profile, hash),
  active: (id, value) => setStaffActive(getStore(), id, value),
});
export const GET = api.GET;
export const POST = api.POST;
