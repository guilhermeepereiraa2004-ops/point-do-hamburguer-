import { getAdminIdentity } from "@/actions/admin";
import { getDashboard, updateStatus, updateCatalog } from "@/actions/store";
import { getStore } from "@/db";
import { readCustomerOrders } from "@/db/customer-orders";
import { readStaffDashboard } from "@/db/staff-operations";
import { after } from "next/server";
import { dispatchOrderPush } from "@/lib/order-push";
import { createPanelApi } from "@/lib/panel-api";
export const maxDuration = 120;
const api = createPanelApi({
  identity: getAdminIdentity,
  ownerData: async () => ({ ...await getDashboard(), role: "admin" }),
  staffData: () => readStaffDashboard(getStore()),
  status: updateStatus, catalog: updateCatalog,
  history: phone => readCustomerOrders(getStore(), phone),
  dispatch: () => after(dispatchOrderPush),
});
export const GET = api.GET;
export const POST = api.POST;
