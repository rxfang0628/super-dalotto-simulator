const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const PORT = Number(process.env.PORT || 3000), ROOT = __dirname, PRICE = 2;
const PRIZES = {1:50000000,2:1000000,3:3000,4:200,5:10,6:5};
let jackpot=50000000,totalBets=0,totalWins=0,round=1;
const players=new Map(), streams=new Set();
const id=()=>`P-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
function getPlayer(playerId){if(!players.has(playerId))players.set(playerId,{id:playerId,balance:1000,pending:[],lastResults:[],lastDraw:null});return players.get(playerId)}
function pick(max,count){const out=[];while(out.length<count){const n=Math.floor(Math.random()*max)+1;if(!out.includes(n))out.push(n)}return out.sort((a,b)=>a-b)}
function prize(f,b){if(f===5&&b===2)return PRIZES[1];if(f===5&&b===1)return PRIZES[2];if((f===5&&b===0)||(f===4&&b===2))return PRIZES[3];if((f===4&&b===1)||(f===3&&b===2))return PRIZES[4];if((f===4&&b===0)||(f===3&&b===1)||(f===2&&b===2))return PRIZES[5];if((f===3&&b===0)||(f===2&&b===1)||(f===1&&b===2)||(f===0&&b===2))return PRIZES[6];return 0}
function publicState(playerId){const p=getPlayer(playerId);return{playerId,playerBalance:p.balance,jackpot,totalBets,totalWins,round,pending:p.pending,lastResults:p.lastResults,lastDraw:p.lastDraw}}
function send(res,status,data,type="application/json; charset=utf-8"){res.writeHead(status,{"Content-Type":type,"Cache-Control":"no-store"});res.end(type.startsWith("application/json")?JSON.stringify(data):data)}
function broadcast(){for(const stream of streams)stream.res.write(`data: ${JSON.stringify(publicState(stream.playerId))}\n\n`)}
function body(req){return new Promise((resolve,reject)=>{let raw="";req.on("data",c=>raw+=c);req.on("end",()=>{try{resolve(raw?JSON.parse(raw):{})}catch(e){reject(e)}});req.on("error",reject)})}
function settleAll(){const front=pick(35,5),back=pick(12,2),drawRound=round;for(const p of players.values()){p.lastResults=p.pending.map(t=>{const hf=t.front.filter(n=>front.includes(n)).length,hb=t.back.filter(n=>back.includes(n)).length,amount=Math.round(prize(hf,hb)*t.mult*(1+t.add/10));return{...t,hitsFront:hf,hitsBack:hb,prize:amount}});const payout=p.lastResults.reduce((s,t)=>s+t.prize,0);p.balance+=payout;totalWins+=payout;p.pending=[];p.lastDraw={round:drawRound,front,back}}const payout=[...players.values()].reduce((s,p)=>s+p.lastResults.reduce((x,t)=>x+t.prize,0),0);jackpot=Math.max(0,jackpot-payout);round++;return{front,back,round:drawRound}}
const server=http.createServer(async(req,res)=>{const parsed=new URL(req.url,`http://${req.headers.host||"localhost"}`),pathname=parsed.pathname;try{
if(pathname==="/api/session"&&req.method==="GET"){const playerId=parsed.searchParams.get("player")||id();return send(res,200,publicState(playerId))}
if(pathname==="/api/state"&&req.method==="GET")return send(res,200,publicState(parsed.searchParams.get("player")||id()));
if(pathname==="/api/events"&&req.method==="GET"){const playerId=parsed.searchParams.get("player")||id();getPlayer(playerId);res.writeHead(200,{"Content-Type":"text/event-stream; charset=utf-8","Cache-Control":"no-cache","Connection":"keep-alive"});res.write(`data: ${JSON.stringify(publicState(playerId))}\n\n`);const stream={res,playerId};streams.add(stream);req.on("close",()=>streams.delete(stream));return}
if(pathname==="/api/bet"&&req.method==="POST"){const data=await body(req),p=getPlayer(data.player);if(!Array.isArray(data.tickets)||!data.tickets.length)return send(res,400,{error:"请至少投注一注"});const tickets=data.tickets.map(t=>({front:[...t.front].map(Number),back:[...t.back].map(Number),mult:Number(t.mult),add:Number(t.add)}));if(tickets.some(t=>t.front.length!==5||t.back.length!==2||![1,2,5,10].includes(t.mult)||t.add<0||t.add>10))return send(res,400,{error:"投注参数无效"});const cost=tickets.reduce((s,t)=>s+PRICE*t.mult+t.add,0);if(p.balance<cost)return send(res,400,{error:"余额不足"});p.balance-=cost;p.pending.push(...tickets);jackpot+=cost;totalBets+=tickets.length;broadcast();return send(res,200,{...publicState(p.id),cost})}
if(pathname==="/api/draw"&&req.method==="POST"){const data=await body(req),p=getPlayer(data.player);if(!p.pending.length)return send(res,400,{error:"当前没有待开奖投注"});const result=settleAll();broadcast();return send(res,200,{...publicState(p.id),draw:result})}
if(pathname.startsWith("/api/"))return send(res,404,{error:"接口不存在"});
const filePath=pathname==="/"?path.join(ROOT,"index.html"):path.join(ROOT,pathname.replace(/^\//,""));if(!filePath.startsWith(ROOT)||!fs.existsSync(filePath)||fs.statSync(filePath).isDirectory())return send(res,404,"Not found","text/plain; charset=utf-8");const ext=path.extname(filePath),types={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8"};res.writeHead(200,{"Content-Type":types[ext]||"application/octet-stream"});fs.createReadStream(filePath).pipe(res)
}catch(error){send(res,500,{error:error.message})}});
server.listen(PORT,()=>console.log(`Super Dalotto server: http://localhost:${PORT}`));
