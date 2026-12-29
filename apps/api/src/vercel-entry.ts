import handler from "./app.js";
import { createGatewayTransportHandler } from "./transport.js";

// Vercel may report either the canonical custom alias or its exact generated
// deployment host. The logical signature authority is always the explicitly
// configured alias; no inbound Host/forwarding header supplies authority.
const deployment=process.env.VERCEL_URL;
const deploymentOrigin=deployment&&/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.vercel\.app$/.test(deployment)?"https://"+deployment:undefined;
export default {
 fetch:createGatewayTransportHandler(handler,{
  expectedOrigin:process.env.ORCHESTRA_API_ORIGIN,
  deploymentOrigin,
 },process.env.ORCHESTRA_GATEWAY_DIAGNOSTICS==="1"),
};
