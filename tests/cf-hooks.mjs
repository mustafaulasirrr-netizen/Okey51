export async function resolve(spec, ctx, next) {
  if (spec === "cloudflare:workers")
    return { url: "data:text/javascript,export class DurableObject{constructor(c,e){this.ctx=c;this.env=e}}", shortCircuit: true };
  return next(spec, ctx);
}
