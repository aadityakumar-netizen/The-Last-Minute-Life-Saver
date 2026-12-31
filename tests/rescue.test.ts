import { test } from "node:test";
import assert from "node:assert/strict";
import { generateRescue } from "../backend/rescue.js";
import { requestRescuePlan } from "../src/utils/rescueClient.js";
import { beginRescue, localRescuePlan, nextRescueStep, rescueBudget, tickRescue, toggleRescueTimer, validRescueTask, validateRescueSteps } from "../src/utils/rescuePlan.js";
import type { Task } from "../src/types.js";

const task: Task = {id:"test", title:"Finish data structures assignment", estimatedTime:30, dueDate:"2027-01-01T11:00", notes:"", importance:"high", completed:false, category:"assignment"};
const steps = [{ id:"step1", title:"Draft the solution", duration:10, description:"Write pseudocode for the first problem.", mentalFocus:"One step at a time." }, {id:"step2",title:"Test your solution",duration:20,description:"Run examples and submit when ready.",mentalFocus:"Verify the essentials."}];
const aiPlan = {source:"ai",steps};
const response = (body: unknown, status=200) => new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}});
const mock = (fn: (...args:any[]) => Promise<Response>) => fn as typeof fetch;
test("local rescue plan fits short and long estimates and has actionable valid steps", () => {
  for (const estimate of [1,2,3,4,5,25,30,120,1440,100000]) {
    const q = {...task,estimatedTime:estimate};
    const plan = localRescuePlan(q);
    assert.equal(plan.source,"local");
    assert.ok(validateRescueSteps(plan.steps,rescueBudget(q)));
    assert.equal(plan.steps.reduce((sum,s)=>sum+s.duration,0),rescueBudget(q));
  }
  assert.ok(validRescueTask(task));
  for (const invalid of [null, {}, {title:"",estimatedTime:10},{title:"A",estimatedTime:0}, {title:"A",estimatedTime:Infinity}]) assert.equal(validRescueTask(invalid),false);
});
test("reject empty, malformed, duplicate, fractional, or oversized AI plans", () => {
  for (const bad of [null,[],[{}],[{...steps[0],duration:0}],[{...steps[0],duration:1.2}],[{...steps[0],duration:31}],[{...steps[0],title:" "}],[steps[0],steps[0]],[{...steps[0],description:42}]]) assert.equal(validateRescueSteps(bad,30),null);
  assert.deepEqual(validateRescueSteps(steps,30),steps);
});
test("server uses valid AI results, otherwise falls back for missing key, invalid output, error and timeout", async () => {
  assert.deepEqual(await generateRescue(task,async()=>JSON.stringify({steps})),aiPlan);
  assert.equal((await generateRescue(task,null)).source,"local");
  assert.equal((await generateRescue(task,async()=>"{bad")).source,"local");
  assert.equal((await generateRescue(task,async()=>({steps:[]}))).source,"local");
  assert.equal((await generateRescue(task,async()=>{throw new Error("provider error");})).source,"local");
  let aborted = false;
  const plan = await generateRescue(task,signal=>new Promise(()=>{signal.addEventListener("abort",()=>{aborted=true;});}),10);
  assert.equal(aborted,true);
  assert.equal(plan.source,"local");
});
test("client handles valid AI, explicit local source, failed HTTP, invalid response and connection failures", async () => {
  const signal = new AbortController().signal;
  assert.deepEqual(await requestRescuePlan(task,signal,mock(async()=>response(aiPlan))),aiPlan);
  assert.equal((await requestRescuePlan(task,signal,mock(async()=>response({source:"local",steps})))).source,"local");
  for (const r of [response({},401),response({},403),response({},429),response({},503),response({source:"ai",steps:[]}),new Response("not json")]) {
    const local=await requestRescuePlan(task,signal,mock(async()=>r));
    assert.equal(local.source,"local");
    assert.ok(validateRescueSteps(local.steps,30));
  }
  assert.equal((await requestRescuePlan(task,signal,mock(async()=>{throw new Error("offline");}))).source,"local");
});
test("client timeout falls back and logout or cancel does not open a plan", async () => {
  let aborted = false;
  const q = await requestRescuePlan(task,new AbortController().signal,mock(async(_url,init)=>new Promise(()=>init.signal.addEventListener("abort",()=>{aborted=true;}))),10);
  assert.equal(aborted,true);
  assert.equal(q.source,"local");
  const controller=new AbortController();
  const pending=requestRescuePlan(task,controller.signal,mock(async()=>new Promise(()=>{})),1000);
  controller.abort();
  await assert.rejects(pending);
});
test("wall-clock timer, pause/resume, auto-advance, skip, and final completion", () => {
  const first=beginRescue(task,aiPlan as any,1000);
  assert.equal(first.timeRemaining,600);
  assert.equal(tickRescue(first,61000).timeRemaining,540);
  const paused=toggleRescueTimer(first,61000);
  assert.equal(paused.isRunning,false);
  assert.equal(tickRescue(paused,121000).timeRemaining,540);
  const resumed=toggleRescueTimer(paused,121000);
  assert.equal(tickRescue(resumed,181000).timeRemaining,480);
  const second=tickRescue(resumed,661000);
  assert.equal(second.currentStepIndex,1);
  assert.equal(second.timeRemaining,1200);
  const end=tickRescue(second,1861000);
  assert.equal(end.finished,true);
  assert.equal(end.timeRemaining,0);
  assert.equal(end.isRunning,false);
  assert.equal(toggleRescueTimer(end,1900000),end);
  assert.equal(nextRescueStep(nextRescueStep(first,3000),4000).finished,true);
  assert.equal(nextRescueStep(paused,3000).isRunning,false);
});
