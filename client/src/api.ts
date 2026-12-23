// Typed RPC client. Types come straight from `server/src/actions.ts` — no
// codegen. `createActionClient` returns a proxy that POSTs `{action, args}`
// to `./actions` and returns the typed response.
//
// `import type { Actions }` is type-only by design: the client bundle never
// pulls in any server runtime (bun:sqlite, file APIs, etc.). With
// `verbatimModuleSyntax: true`, dropping `type` is a compile error.

import type { Actions } from "../../server/src/actions";
import { createActionClient } from "@hatch/space-sdk/client";

/** localStorage key for the standalone clients (PC / Android / iOS shells). */
export const API_ENDPOINT_KEY = "gaokao.apiEndpoint";

/**
 * Inside Muse the default `./actions` endpoint is correct. The standalone
 * clients bundle this same frontend without a Muse host, so they let the
 * user point it at a deployed actions server from the 客户端 tab; when set,
 * that address wins.
 */
function resolveEndpoint(): string | undefined {
  try {
    const saved = localStorage.getItem(API_ENDPOINT_KEY)?.trim();
    if (saved) return saved;
  } catch {
    // localStorage unavailable (private mode etc.) — fall back to default.
  }
  return undefined;
}

export const api = createActionClient<typeof Actions>({
  endpoint: resolveEndpoint(),
});

// Re-exported for convenience so client code can do
//
//     import { api, type ApiResponse } from "./api";
//     type Article = ApiResponse<typeof api, "listArticles">["articles"][number];
//
// They are also available directly from "@hatch/space-sdk/client".
export type { ApiRequest, ApiResponse } from "@hatch/space-sdk/client";
