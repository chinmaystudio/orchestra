import { createServer } from "node:http";
import handler from "./app.js";
import { createGatewayTransportHandler } from "./transport.js";
const port = Number(process.env.PORT ?? 3000);
const host = "127.0.0.1";
const transportHandler=createGatewayTransportHandler(handler,{expectedOrigin:"http://"+host+":"+port,allowLoopback:true});
createServer(async (incoming, outgoing) => {
  try {
    let n = 0;
    const bits: Buffer[] = [];
    for await (const b of incoming) {
      n += b.length;
      if (n > 393216) {
        outgoing.writeHead(413, {
          "content-type": "application/json",
          "cache-control": "no-store",
        });
        outgoing.end(
          JSON.stringify({
            error: {
              code: "BODY_TOO_LARGE",
              message: "Request too large.",
              requestId: crypto.randomUUID(),
            },
          }),
        );
        return;
      }
      bits.push(b);
    }
    const hdr = new Headers();
    for (let i = 0; i < incoming.rawHeaders.length; i += 2)
      hdr.append(incoming.rawHeaders[i]!, incoming.rawHeaders[i + 1]!);
    let path = incoming.url ?? "/";
    if (!path.startsWith("/") || path.startsWith("//")) throw Error("invalid");
    const res = await transportHandler(
      new Request("http://" + host + ":" + port + path, {
        method: incoming.method,
        headers: hdr,
        body: bits.length ? new Uint8Array(Buffer.concat(bits)) : undefined,
      }),
    );
    outgoing.statusCode = res.status;
    for (const [k, v] of res.headers)
      if (k !== "set-cookie") outgoing.setHeader(k, v);
    const cookies = res.headers.getSetCookie();
    if (cookies.length) outgoing.setHeader("set-cookie", cookies);
    outgoing.end(Buffer.from(await res.arrayBuffer()));
  } catch {
    outgoing.statusCode = 503;
    outgoing.end();
  }
}).listen(port, host, () =>
  console.log("Orchestra API listening on loopback port " + port),
);
