import { GatewayError, canonicalizeGatewayRequest, GATEWAY_TARGET, type TransportOptions } from "@orchestra/contracts/gateway";
import { errorResponse, Fault } from "./common.js";

const reasons=new Set([
  "gateway_target_missing","gateway_target_invalid","gateway_origin_unconfigured",
  "gateway_transport_authority","gateway_transport_route","gateway_encoding_invalid",
  "gateway_envelope_invalid","gateway_forwarded_missing","gateway_manifest_invalid",
  "gateway_signature_headers_invalid","gateway_metadata_invalid","gateway_signature_invalid",
  "gateway_key_invalid","gateway_digest_invalid","gateway_replay","replay_store_unavailable",
  "payload_too_large",
]);

/** Fixed error classification only. Never print request URL, header or body. */
export function logGatewayFailure(e:unknown,request:Request,enabled:boolean){
 if(!enabled||!(e instanceof GatewayError)||!request.headers.has(GATEWAY_TARGET))return;
 console.warn("orchestra_gateway_reject stage="+(reasons.has(e.code)?e.code:"gateway_other"));
}

export function createGatewayTransportHandler(
 handler:(request:Request)=>Promise<Response>,
 opts:TransportOptions,
 diagnostics=false,
){
 return async function(transport:Request){
  let canonical:Request;
  try{
   canonical=await canonicalizeGatewayRequest(transport,opts);
  }catch(e){
   logGatewayFailure(e,transport,diagnostics);
   const status=e instanceof GatewayError?e.status:503;
   return errorResponse(new Fault(status,status===503?"SERVICE_UNAVAILABLE":"INVALID_GATEWAY","Request could not be verified."));
  }
  // The application still performs signature, content and nonce validation
  // on this reconstructed, untrusted candidate before dispatch.
  return handler(canonical);
 };
}
