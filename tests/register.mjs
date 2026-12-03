// Sınamalarda Cloudflare'e özel "cloudflare:workers" modülünün yerine basit bir taklit koyar.
import { register } from "node:module";
register("./cf-hooks.mjs", import.meta.url);
