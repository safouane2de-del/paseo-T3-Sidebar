import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

// Layout is personal to each Paseo device, not shared agent metadata.
export const sidebarPreferences = defineSettings({
  id: "sidebar-display",
  scope: "device",
  version: 1,
  schema: z.object({ settledOpen: z.boolean().default(false) }),
});
