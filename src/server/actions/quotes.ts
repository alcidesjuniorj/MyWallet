"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/session";
import { refreshQuotes } from "@/lib/quotes/refresh";
import { recordSnapshots } from "@/server/queries/portfolio-view";

export async function refreshQuotesAction(force = true) {
  const user = await requireUser();
  const res = await refreshQuotes(user.id, force);
  await recordSnapshots(user.id).catch(() => undefined);
  revalidatePath("/", "layout");
  return res;
}
