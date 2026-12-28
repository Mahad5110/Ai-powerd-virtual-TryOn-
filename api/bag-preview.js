const maxBytes = 1800000;

async function readBody(req) {
  if (req.body) return req.body;
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw new Error("Body too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString());
}

function jpeg(data) {
  if (
    typeof data !== "string" ||
    !data.startsWith("data:image/jpeg;base64,/9j/")
  ) {
    throw new Error("Invalid image");
  }
  return new Blob([Buffer.from(data.split(",")[1], "base64")], {
    type: "image/jpeg",
  });
}

export default async function preview(req, res, env = process.env) {
  function reply(status, body) {
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(body));
  }
  if (
    req.method !== "POST" ||
    !req.headers["content-type"]?.startsWith("application/json")
  ) {
    return reply(400, { message: "Expected a JSON POST request." });
  }
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = env;
  if (!account || !token)
    return reply(503, {
      message:
        "Cloudflare AI is not configured. Add the account ID and API token on the server.",
    });
  if (Number(req.headers["content-length"]) > maxBytes)
    return reply(413, { message: "Images too large." });
  const form = new FormData();
  try {
    const { photo, bag, shoes, shoulder, ratio } = await readBody(req);
    const footwear = shoes !== undefined;
    if (
      (footwear ? bag !== undefined : !["Left", "Right"].includes(shoulder)) ||
      !Number.isFinite(ratio) ||
      ratio <= 0
    )
      throw new Error();
    const dimension = (value) =>
      String(Math.max(256, Math.round(value / 16) * 16));
    form.append("width", dimension(1024 * Math.min(1, ratio)));
    form.append("height", dimension(1024 * Math.min(1, 1 / ratio)));
    form.append("input_image_0", jpeg(photo), "person.jpg");
    form.append("input_image_1", jpeg(footwear ? shoes : bag), footwear ? "shoes.jpg" : "bag.jpg");
    const instruction = footwear
      ? "Replace footwear on each visible foot with the matching left or right shoe from image 1. Preserve the exact silhouette, material, colors, sole, details and branding. Align each shoe with its ankle and toe direction. Keep trouser hems in front where they overlap. Match floor contact and shadows. Do not add extra feet or loose shoes."
      : `The person carries the exact single handbag from image 1 on their anatomical ${shoulder.toLowerCase()} shoulder. Place the handle over the shoulder, the rear strap behind the arm, and the bag naturally against their side. Preserve bag shape, color, material, hardware, logo and proportions.`;
    form.append(
      "prompt",
      `Edit image 0. ${instruction} Match light, contact shadows and perspective. Preserve face, hands, clothing, pose, framing and background. Photorealistic photograph.`,
    );
  } catch {
    return reply(400, { message: "Invalid photo or product. Please try again." });
  }
  try {
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/run/@cf/black-forest-labs/flux-2-klein-4b`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
        signal: AbortSignal.timeout(60000),
      },
    );
    if (response.status === 429)
      return reply(429, {
        message: "Cloudflare usage limit reached. Try later.",
      });
    if ([401, 403].includes(response.status))
      return reply(502, {
        message:
          "Check the server's Cloudflare account ID and Workers AI permissions.",
      });
    if (!response.ok) {
      const details = await response.json().catch(()=>null);
      if (details?.errors?.[0]?.code === 3030) {
        return reply(422,{message:"Cloudflare flagged this result. Please choose another photo or product."});
      }
      throw new Error();
    }
    if (response.headers.get("content-type")?.startsWith("image/")) {
      return reply(200, {image:Buffer.from(await response.arrayBuffer()).toString("base64")});
    }
    const result = await response.json();
    const image = result.result?.image ?? result.image;
    if (typeof image !== "string" || !image) throw new Error();
    return reply(200, { image });
  } catch (error) {
    console.warn("AI preview failed",error.name,error.cause?.code);
    return reply(502, {
      message: "Cloudflare could not generate this preview. Try again later.",
    });
  }
}
