import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.js';

const id='12345678-0000-4000-8000-123456789012';
const goal={id,title:'Five-day meal plan',context:'Simple vegetarian meals',result:'{}',status:'queued'};
const textOutput=(text,annotations=[])=>({output:[{type:'message',content:[{type:'output_text',text,annotations}]}]});
function fixture(state='queued',output=textOutput('Ready'),status=200){
 const requests=[],writes=[];const g={...goal,status:state};
 const db={prepare(sql){return {args:[],sql,bind(...args){this.args=args;return this},async first(){
  if(sql.includes('FROM agent_deliverables'))return {content:'Previously saved report',created_at:'2026-11-27'};
  if(sql.includes('FROM agent_goals'))return g;
  return null;
 },async all(){
  if(sql.includes('FROM agent_goals g'))return {results:[{...g,latest_work:'2026-11-27'}]};
  return {results:[]};
 },async run(){writes.push(this);return {meta:{changes:1}}}}},async batch(q){writes.push(...q);return []}};
 const env={OPENAI_API_KEY:'fake-key',NEMO_ACCESS_TOKEN:'fake-token',NEMO_DB:db};
 const original=globalThis.fetch;
 globalThis.fetch=async(url,init)=>{assert.equal(url,'https://api.openai.com/v1/responses');assert.equal(init.headers.Authorization,'Bearer fake-key');requests.push(JSON.parse(init.body));return new Response(JSON.stringify(output),{status})};
 function send(payload,token='fake-token'){return worker.fetch(new Request('https://example.invalid/',{method:'POST',headers:{Origin:'https://drmj25.github.io',Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(payload)}),env)}
 return {requests,writes,send,restore:()=>{globalThis.fetch=original}};
}
function assertRequest(req,limit){assert.equal(req.model,'gpt-6-luna');assert.deepEqual(req.reasoning,{effort:'none'});assert.equal(req.store,false);assert.equal(req.max_output_tokens,limit);}
test('chat and JPEG preserve request and storage limits',async()=>{const f=fixture();try{
 let r=await f.send({message:'Hello'});assert.equal(r.status,200);assert.equal((await r.json()).reply,'Ready');assertRequest(f.requests[0],500);
 r=await f.send({message:'Describe photo',image:'data:image/jpeg;base64,/9j/2Q=='});assert.equal(r.status,200);assertRequest(f.requests[1],500);assert.equal(f.requests[1].input.at(-1).content[1].type,'input_image');
 r=await f.send({message:'Hello'},'wrong');assert.equal(r.status,401);assert.equal(f.requests.length,2);
 }finally{f.restore()}});
test('planning saves an approval-gated JSON plan',async()=>{const f=fixture('queued',textOutput(JSON.stringify({summary:'Meal plan',steps:['Plan meals','List groceries','Review'],questions:[],needsApproval:true})));try{
 const r=await f.send({action:'agent_run',id});assert.deepEqual(await r.json(),{processed:true});assertRequest(f.requests[0],650);
 const saved=f.writes.find(x=>x.sql.includes("status='awaiting_approval'"));assert.ok(saved);assert.equal(JSON.parse(saved.args[0]).needsApproval,true);
 }finally{f.restore()}});
test('approved plan produces a draft; unapproved does not call OpenAI',async()=>{const f=fixture('approved',textOutput('## Shopping list\n- Beans'));try{
 let r=await f.send({action:'agent_deliverable_create',id});assert.deepEqual(await r.json(),{created:true});assertRequest(f.requests[0],2200);assert.ok(f.writes.some(x=>x.sql.includes('INSERT INTO agent_deliverables')&&x.args[1].includes('Beans')));
 }finally{f.restore()}
 const u=fixture('awaiting_approval');try{let r=await u.send({action:'agent_deliverable_create',id});assert.ok((await r.json()).error);assert.equal(u.requests.length,0);}finally{u.restore()}});
test('research requires completed web search and HTTPS citations before saving',async()=>{const output=textOutput('Verified result',[{type:'url_citation',url:'https://example.org/source',title:'Source'}]);output.output.unshift({type:'web_search_call',status:'completed'});const f=fixture('approved',output);try{
 const r=await f.send({action:'agent_research_create',id});assert.deepEqual(await r.json(),{created:true,source_count:1});const req=f.requests[0];assertRequest(req,2400);assert.deepEqual(req.tools,[{type:'web_search',search_context_size:'medium'}]);assert.equal(req.tool_choice,'required');assert.ok(f.writes.some(x=>x.sql.includes('INSERT INTO agent_deliverables')&&x.args[1].includes('https://example.org/source')));
 }finally{f.restore()}
 const variants=[textOutput('Unsupported claim'),{output:[{type:'web_search_call',status:'completed'},...textOutput('No citations').output]},{output:[{type:'web_search_call',status:'in_progress'},...textOutput('Not complete',[{type:'url_citation',url:'https://example.org/source'}]).output]}];
 for(const v of variants){const u=fixture('approved',v);try{const r=await u.send({action:'agent_research_create',id});assert.equal(r.status,502);assert.ok(!u.writes.some(x=>x.sql.includes('INSERT INTO agent_deliverables')));assert.ok(u.writes.some(x=>x.args[0]==='research_error'));}finally{u.restore()}}
});
test('provider error preserves a previously saved draft',async()=>{const f=fixture('deliverable_ready',{error:'test provider error'},503);try{const r=await f.send({action:'agent_research_create',id});assert.equal(r.status,502);assert.ok(!f.writes.some(x=>x.sql.includes('INSERT INTO agent_deliverables')));assert.ok(f.writes.some(x=>x.args[0]==='deliverable_ready'));}finally{f.restore()}});
test('existing reports and project timeline remain readable without OpenAI calls',async()=>{const f=fixture('deliverable_ready');try{let r=await f.send({action:'agent_deliverable_get',id});assert.equal((await r.json()).deliverable.content,'Previously saved report');r=await f.send({action:'workspace_list'});assert.equal((await r.json()).projects[0].root_id,id);assert.equal(f.requests.length,0);assert.equal(f.writes.length,0);}finally{f.restore()}});
