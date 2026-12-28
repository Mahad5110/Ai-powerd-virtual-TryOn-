import {spawn} from "node:child_process";
import {resolve,join} from "node:path";
import {existsSync} from "node:fs";

let busy = false;

export async function fastfit(req,res,home) {
  const reply = (status,body)=>{
    if(res.destroyed || res.writableEnded) return;
    res.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store"});
    res.end(JSON.stringify(body));
  };
  const local = ["127.0.0.1","::1","::ffff:127.0.0.1"].includes(req.socket.remoteAddress);
  if (!local || req.method!=="POST" || !req.headers["content-type"]?.startsWith("application/json") ||
      (req.headers.origin && new URL(req.headers.origin).host!==req.headers.host)) {
    return reply(403,{message:"FastFit is available on localhost only."});
  }
  const runtime=resolve(home || "../../work");
  const python=join(runtime,"ffenv",process.platform==="win32"?"Scripts/python.exe":"bin/python");
  if(!existsSync(python)||!existsSync(join(runtime,"weights","vae","diffusion_pytorch_model.bin"))){
    return reply(503,{message:"The local FastFit runtime or weights are missing."});
  }
  let payload;
  try{
    let raw="";
    for await(const chunk of req){
      raw+=chunk;
      if(raw.length>5000000) throw new Error();
    }
    const {photo,product,label,pieces}=JSON.parse(raw);
    if(!["shoe","bag"].includes(label)||![photo,product].every(s=>typeof s==="string"&&s.startsWith("data:image/jpeg;base64,/9j/")) ||
      !Array.isArray(pieces)||!pieces.length||pieces.length>2 ||
      !pieces.every(p=>[p.x,p.y,p.angle,p.size].every(Number.isFinite)&&p.x>=0&&p.x<=100&&p.y>=0&&p.y<=100&&p.size>0&&p.size<=150&&Math.abs(p.angle)<=180)) throw new Error();
    payload=JSON.stringify({photo,product,label,pieces});
  }catch{
    return reply(400,{message:"Choose a photo and position the item inside it."});
  }
  if(busy) return reply(409,{message:"Another FastFit image is processing. Try again shortly."});
  busy=true;
  const child=spawn(python,[resolve("backend/fastfit.py")],{
    windowsHide:true,env:{...process.env,FASTFIT_HOME:runtime},timeout:1200000
  });
  let output="";
  child.stdout.on("data",data=>{output+=data;});
  child.stderr.pipe(process.stderr,{end:false});
  child.on("error",()=>reply(503,{message:"Could not start local FastFit."}));
  child.stdin.on("error",()=>child.kill());
  res.on("close",()=>{if(!res.writableEnded) child.kill();});
  child.on("close",code=>{
    busy=false;
    const image=output.trim().split("\n").pop();
    if(code!==0||!image.startsWith("/9j/")) return reply(500,{message:"FastFit failed. Check the local server log."});
    reply(200,{image});
  });
  child.stdin.end(payload);
}
