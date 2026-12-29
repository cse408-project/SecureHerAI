import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";

async function request(route,token,body,method=body?"POST":"GET",expected=200) {
  const headers={"Content-Type":"application/json"};
  if(token) headers.Authorization="Bearer "+token;
  const response=await fetch("http://127.0.0.1:8180/api"+route,{method,headers,body:JSON.stringify(body)});
  const data=await response.text();
  assert.equal(response.status,expected,route+" returned HTTP "+response.status);
  return data ? JSON.parse(data) : null;
}
const counts=await request("/demo/ready");
assert.deepEqual({...counts,notifications:0},{users:938,responders:156,trusted_contacts:1610,favorite_places:1560,
  incident_reports:2079,alerts:440,report_evidence:206,responder_documents:78,notifications:0});
assert.ok(counts.notifications>=1000);
console.log("Population and evidence counts passed");
const [student,contact,neighbor,police,admin,otherAdmin]=await Promise.all([1,2,3,151,181,182].map(async id=>
  (await request("/demo/login/"+id,null,{})).token));
await request("/admin/stats",student,undefined,"GET",403);
await request("/admin/stats",otherAdmin);
assert.equal((await request("/user/verification",student)).identityVerified,true);
assert.equal((await request("/user/verification",contact)).status,"PENDING");
assert.equal((await request("/user/verification",neighbor)).status,"DECLINED");
await request("/responder/pending-alerts",police);
const starter=(await request("/demo/login/26",null,{})).token;
assert.equal((await request("/sos/alerts",starter)).alerts.some(a=>["WAITING","ACTIVE"].includes(a.status)),false);
const onboarding="/user/safety-setup";
const start=await request(onboarding,starter);
assert.equal(start.step,1);
assert.equal(start.homeId,null);
assert.equal(start.reviewed,false);
assert.equal(start.voiceConfigured,false);
assert.equal(start.hasTextRecipient,false);
assert.equal(start.hasPhone,false);
await request(onboarding,starter,{step:4},"PUT",400);
for (const step of [2,3,0]) {
  await request(onboarding,starter,{step},"PUT",204);
  assert.equal((await request(onboarding,starter)).step,step);
}
await request("/settings/sos-keyword",starter,{sosKeyword:"help"},"PUT");
assert.equal((await request(onboarding,starter)).voiceConfigured,true);
assert.equal((await request(onboarding,student)).step,0);
assert.equal((await request(onboarding,student)).reviewed,true);
console.log("Setup steps, skip, account isolation and explicit phrase confirmation passed");
for (const path of ["/admin/evidence?paged=true", "/admin/identities?approved=true", "/admin/identities?approved=false"]) {
  await request(path+"&page=0",student,undefined,"GET",403);
  await request(path+"&page=-1",admin,undefined,"GET",400);
  const first=await request(path+"&page=0",admin);
  assert.ok(first.items.length<=12);
  if (path.includes("identities")) assert.ok(first.items.every(row=>row.status===(path.endsWith("true")?"APPROVED":"PENDING")));
  if (first.hasMore) {
    assert.equal(first.items.length,12);
    const next=await request(path+"&page=1",admin);
    assert.ok(next.items.length);
    const keys=[...first.items,...next.items].map(row=>row.version ?? row.kind+row.id);
    assert.equal(keys.length,new Set(keys).size);
  }
}
console.log("Admin identity and case evidence pages passed");
const pending=await request("/admin/responder-applications",admin);
assert.equal(pending.length,50);
pending.push(...await request("/admin/responder-applications?page=1",admin));
assert.equal(new Set(pending.map(p=>p.application.userId)).size,78);
const pins = await request("/map/incidents",student);
assert.equal(pins.length,1808);
assert.ok(pins.every(pin => pin.generated));
assert.equal(new Set(pins.map(pin=>pin.id)).size,pins.length);
const publicFeed = await request("/report/all-reports",student);
assert.deepEqual(new Set(publicFeed.reports.map(r=>r.reportId)), new Set(pins.map(pin=>pin.id)));
assert.ok(publicFeed.reports.every(r=>r.visibility==="public" && r.generated));
assert.ok(pins.every(pin=>pin.latitude>20 && pin.latitude<27 && pin.longitude>88 && pin.longitude<93));
console.log("Public report feed and map agree across Bangladesh");
const officer=pending.find(p=>p.email==="person4@example.test");
assert.ok(officer.documentVersion);
const check=await request("/admin/responder-applications/"+officer.application.userId+"/check?version="+officer.documentVersion,admin,{});
console.log("Synthetic document fields",check);
await request("/admin/responder-applications/"+officer.application.userId,admin,{
  decision:"APPROVED",documentVersion:officer.documentVersion,detailsConfirmed:true,
  submittedAt:officer.application.submittedAt,reviewedName:officer.fullName},"PUT");
const approved=await request("/demo/login/4",null,{});
await request("/responder/profile",approved.token);
console.log("Role separation and responder approval passed");
const directory = {query:"person4@example.test",page:0,role:"RESPONDER"};
await request("/admin/directory",student,directory,"POST",403);
const member = (await request("/admin/directory",admin,directory)).accounts[0];
assert.equal(member.id,officer.application.userId);
await request("/admin/users/"+member.id,student,undefined,"GET",403);
const original = await request("/admin/users/"+member.id,admin);
assert.equal(original.responderVerified,true);
assert.ok(original.latitude && original.longitude && original.address.includes("SIM-4"));
assert.equal((await request("/admin/activity",admin)).length,7);
const proposal = {responderType:original.service,badgeNumber:original.badge,branchName:"Example unit",
  address:"Unit 4, Training Centre, Dhaka",workLatitude:23.753,workLongitude:90.399};
await request("/responder-application",approved.token,{...proposal,workLatitude:91},"POST",400);
const firstEdit = await request("/responder-application",approved.token,proposal);
const submitted = await request("/responder-application",approved.token,{...proposal,editingSubmission:firstEdit.submittedAt});
const filtered = await request("/admin/responder-applications?applicant="+member.id,admin);
assert.equal(filtered.length,1);
assert.equal(filtered[0].application.userId,member.id);
await request("/admin/responder-applications/"+member.id,admin,{
  decision:"DECLINED",submittedAt:firstEdit.submittedAt,documentVersion:officer.documentVersion},"PUT",409);
const during = await request("/admin/users/"+member.id,admin);
assert.equal(during.application,"PENDING");
assert.equal(during.responderVerified,true);
assert.equal(during.branch,original.branch);
await request("/admin/responder-applications/"+member.id+"/check?version="+officer.documentVersion,admin,{});
await request("/admin/responder-applications/"+member.id,admin,{
  decision:"APPROVED",documentVersion:officer.documentVersion,detailsConfirmed:true,submittedAt:submitted.submittedAt,reviewedName:officer.fullName},"PUT");
const revised=(await request("/user/profile",approved.token)).data.responderInfo;
assert.equal(revised.workLatitude,proposal.workLatitude);
assert.equal(revised.branchName,proposal.branchName);
assert.notEqual(revised.currentLatitude,proposal.workLatitude);
await request("/user/profile",student,{occupation:"Medical",workAddress:"Unit 1, Training Centre",workLatitude:23.755,workLongitude:90.395},"PUT");
const coverage=await request("/responder-application/coverage",student);
assert.ok(coverage.responders>=3 && coverage.sameService>=1);
await request("/user/profile",student,{occupation:"Doctor"},"PUT");
assert.equal((await request("/user/profile",student)).data.suggestedService,"MEDICAL");
assert.deepEqual(await request("/responder-application/coverage",student),coverage);
await request("/user/profile",student,{occupation:"Teacher"},"PUT");
await request("/responder-application/coverage",student,undefined,"GET",204);
await request("/user/profile",student,{occupation:"Medical",workAddress:"Remote training centre",workLatitude:21.11,workLongitude:92.15},"PUT");
assert.equal((await request("/responder-application/coverage",student)).responders,0);
await request("/user/profile",student,{occupation:"Teacher",clearWorkplace:true},"PUT");
await request("/responder-application/coverage",student,undefined,"GET",204);
const roster="/admin/responder-access/search";
await request(roster,student,{page:0,query:""},"POST",403);
const first=await request(roster,admin,{page:0,query:""});
const second=await request(roster,admin,{page:1,query:""});
assert.equal(first.responders.length,12);
assert.equal(first.hasMore,true);
assert.ok(!second.responders.some(a=>first.responders.some(b=>a.userId===b.userId)));
const match=await request(roster,admin,{page:0,query:first.responders[0].badgeNumber});
assert.ok(match.responders.some(a=>a.userId===first.responders[0].userId));
console.log("Directory, staff search, approved workplace changes and local coverage passed");
const area=await request("/safety/area-activity?latitudeCell=2375&longitudeCell=9039",student);
assert.deepEqual([2373,2374,2375,2376].map(lat=>area.cells.find(c=>c.latitudeCell===lat&&c.longitudeCell===9039)?.level),
  ["UNKNOWN","GREEN","YELLOW","RED"]);
const times=[];
for(const mode of ["walking","cycling","driving"]) {
  const route=await request("/map/route",student,{origin:{latitude:23.755,longitude:90.395},
    destination:{latitude:23.763,longitude:90.399},mode});
  times.push(route.seconds);
}
assert.ok(times[0]>times[1]&&times[1]>times[2]);
console.log("Area scores and mode changes passed");
const {reports}=await request("/report/user-reports",student);
let evidence;
for(const {reportId} of reports) {
  const {report}=await request("/report/details?reportId="+reportId,student);
  if(report.evidence?.length) { evidence=report.evidence[0]; break; }
}
assert.ok(evidence);
const access=await request("/media/access",student,{reference:evidence});
assert.equal(access.contentType,"image/png");
const image=await fetch(new URL(access.path,"http://127.0.0.1:8180"));
assert.ok(image.ok && (await image.arrayBuffer()).byteLength>100);
console.log("Report details and protected evidence passed");
const location={latitude:23.755,longitude:90.395,observedAt:new Date().toISOString(),accuracyMeters:8};
const body={requestId:randomUUID(),location};
const before=await request("/notifications/count",contact);
const initialNearby=await request("/notifications/count",neighbor);
const {alertId}=await request("/sos/manual",student,body,"POST",201);
assert.ok(alertId);
assert.equal((await request("/sos/manual",student,body,"POST",201)).alertId,alertId);
await request("/responder/accept-alert",neighbor,{alertId},"PUT",403);
await wait(5200);
assert.ok((await request("/notifications/count",contact)).unreadCount>before.unreadCount);
const trustedNotice = (await request("/notifications",contact)).notifications.find(n=>n.alertId===alertId && n.type==="EMERGENCY_TRUSTED_CONTACT");
assert.ok(trustedNotice);
assert.ok(!trustedNotice.message.includes("Nila") && !trustedNotice.payload?.latitude);
const trustedUrl = "/notifications/"+trustedNotice.id+"/trusted-sos";
const trustedView = await request(trustedUrl,contact);
assert.equal(trustedView.name,"Nila Rahman");
assert.ok(trustedView.phone && !trustedView.live && !trustedView.reportId);
assert.equal(trustedView.latitude,location.latitude);
assert.ok(!("evidence" in trustedView) && !("email" in trustedView));
for(const who of [neighbor,student,admin,police]) await request(trustedUrl,who,undefined,"GET",404);
const noMapContact=(await request("/demo/login/8",null,{})).token;
const withoutPin=(await request("/notifications",noMapContact)).notifications.find(n=>n.alertId===alertId);
const limitedView=await request("/notifications/"+withoutPin.id+"/trusted-sos",noMapContact);
assert.ok(limitedView.name && limitedView.latitude==null && limitedView.longitude==null && limitedView.observedAt==null);
const notice=await request("/notifications/count",neighbor);
assert.ok(notice.nearby.length>initialNearby.nearby.length);
assert.ok(notice.nearby.every(n=>!n.userId&&!n.alertId&&!n.name));
const invitation=(await request("/responder/pending-alerts",police)).data.find(a=>a.id===alertId);
assert.ok(invitation && invitation.preview && Number.isInteger(invitation.preview.latitudeCell));
assert.ok(!invitation.victim && !invitation.latitude && !invitation.address && !invitation.alertMessage);
await request("/sos/alerts/"+alertId+"/details",police,undefined,"GET",404);
await request("/notifications/alert/"+alertId,neighbor,undefined,"GET",404);
const evidenceSpace="/sos/alerts/"+alertId+"/evidence/workspace";
await request(evidenceSpace,police,undefined,"GET",404);
assert.equal((await request(evidenceSpace,student)).owner,true);
assert.equal((await request(evidenceSpace,admin)).canEdit,false);
await request("/responder/accept-alert",police,{alertId},"PUT");
await request("/responder/accept-alert",police,{alertId},"PUT");
assert.equal((await request(evidenceSpace,police)).canEdit,true);
const assignment=(await request("/responder/accepted-alerts",police)).data.find(a=>a.id===alertId);
assert.ok(assignment?.victim?.fullName && assignment.latitude);
const historyEntry = async () => (await request("/responder/my-alerts",police)).data.find(row=>row.id===alertId);
assert.equal((await historyEntry()).userFullName,assignment.victim.fullName);
assert.equal((await request("/sos/alerts/"+alertId+"/details",police)).success,true);
await request("/responder/alerts/"+alertId+"/emergency-profile",police);
const participant="/sos/alerts/"+alertId+"/participant-location";
assert.equal((await request(participant,student)).participantLocation.source,"PENDING");
assert.equal((await request(participant,police)).participantLocation.source,"INITIAL");
await request(participant,contact,undefined,"GET",404);
const sharePoint=(token,latitude)=>request("/sos/alerts/"+alertId+"/location",token,
  {...location,latitude,observedAt:new Date().toISOString()},"PUT",204);
await sharePoint(police,23.765);
await sharePoint(student,23.756);
assert.equal((await request(participant,student)).participantLocation.latitude,23.765);
assert.equal((await request(participant,police)).participantLocation.latitude,23.756);
assert.equal((await request(trustedUrl,contact)).latitude,23.756);
assert.equal((await request("/sos/alerts/"+alertId+"/location/path",police)).length,2);
await request("/sos/alerts/"+alertId+"/location/path",contact,undefined,"GET",404);
for(const status of ["EN_ROUTE","ARRIVED","RESOLVED"]) await request("/responder/update-status",police,{alertId,status},"PUT");
await request(trustedUrl,contact,undefined,"GET",404);
await request(participant,student,undefined,"GET",404);
const linked=await request("/report/submit",student,{
  alertId, incidentType:"other", description:"Fictional crossing with a broken light.",
  incidentTime:new Date().toISOString(),visibility:"private",anonymous:false,evidence:[],
  location:{latitude:String(location.latitude),longitude:String(location.longitude)}
},"POST",201);
assert.ok(linked.reportId);
await request(trustedUrl,contact,undefined,"GET",404);
for(const [visibility,anonymous] of [["officials_only",false],["public",true],["public",false],["private",false]]) {
  assert.ok((await request("/report/update",student,{reportId:linked.reportId,visibility,anonymous},"PUT")).success);
  if(visibility==="public" && !anonymous) {
    const closedView=await request(trustedUrl,contact);
    assert.equal(closedView.reportId,linked.reportId);
    assert.ok(!closedView.phone && closedView.latitude==null && closedView.longitude==null);
    await request(trustedUrl,neighbor,undefined,"GET",404);
  } else await request(trustedUrl,contact,undefined,"GET",404);
}
console.log("Trusted SOS access, two-way directions, path and closure checks passed");
const finished=(await request("/sos/alerts",student)).alerts.find(a=>a.id===alertId);
assert.equal(finished.status,"FINISHED");
const closed=await historyEntry();
assert.equal(closed.status,"FINISHED");
for(const key of ["userFullName","userEmail","userPhone","userId","address","latitude","longitude","alertMessage"])
  assert.ok(!(key in closed));
await request("/responder/alert-details/"+alertId,police,undefined,"GET",404);
const login=async id=>(await request("/demo/login/"+id,null,{})).token;
const teamOwner=await login(24);
const currentTeam=async ()=>(await request("/sos/alerts",teamOwner)).alerts;
const teamId=(await currentTeam()).find(a=>a.status==="ACTIVE").id;
await request("/sos/alerts/"+teamId+"/location",await login(164),
  {...location,latitude:23.771,observedAt:new Date().toISOString()},"PUT",204);
assert.equal((await request("/sos/alerts/"+teamId+"/participant-location",teamOwner)).participantLocation.latitude,23.771);
for(const [id,expected] of [[171,"ACTIVE"],[164,"FINISHED"]]) {
  await request("/responder/update-status",await login(id),{alertId:teamId,status:"RESOLVED"},"PUT");
  assert.equal((await currentTeam()).find(a=>a.id===teamId).status,expected);
}
console.log("Single and multiple responder status checks passed");
console.log("SOS retry, contact, nearby privacy, acceptance, profile and resolution passed");

const solo=(await request("/demo/login/6",null,{})).token;
await request("/simulation/auto/true",solo,undefined,"PUT");
try {
  const automatic=await request("/sos/manual",solo,{requestId:randomUUID(),location:{
    latitude:23.755,longitude:90.395,observedAt:new Date().toISOString(),accuracyMeters:8
  }},"POST",201);
  let resolved=false;
  for(let i=0;i<18;i++) {
    await wait(4000);
    const {alerts}=await request("/sos/alerts",solo);
    if(alerts.some(a=>(a.id??a.alertId)===automatic.alertId&&a.status==="FINISHED")) {
      resolved=true;
      break;
    }
  }
  assert.ok(resolved,"Expected automatic acceptance through resolution");
  console.log("Automated response passed");
} finally {
  await request("/simulation/auto/false",solo,undefined,"PUT");
}

// Run after the SOS scenarios so the Student remains a personal account throughout those checks.
const sample = new FormData();
const samplePdf = readFileSync(new URL("../output/pdf/SecureHerAI-responder-test.pdf", import.meta.url));
sample.append("file", new Blob([samplePdf], {type:"application/pdf"}), "SecureHerAI-responder-test.pdf");
const upload = await fetch("http://127.0.0.1:8180/api/responder-application/document", {
  method:"POST",headers:{Authorization:"Bearer "+student},body:sample,
});
assert.equal(upload.status,200);
const attachment = await upload.json();
const sampleApplication = await request("/responder-application",student,{
  responderType:"MEDICAL",badgeNumber:"DEMO-7426",branchName:"Orchid Training Clinic",
  address:"Unit 14, Demo Centre, Dhaka, Bangladesh",workLatitude:23.79747,workLongitude:90.42404,
});
const samplePath="/admin/responder-applications/"+sampleApplication.userId;
const [record] = await request("/admin/responder-applications?applicant="+sampleApplication.userId,admin);
assert.equal(record.fullName,"Nila Rahman");
assert.equal(record.documentVersion,attachment.id);
assert.equal(record.application.workLatitude,23.79747);
assert.equal(record.application.workLongitude,90.42404);
assert.equal((await request(samplePath+"/document/preview",admin)).pages,1);
await request(samplePath+"/document/preview",contact,undefined,"GET",403);
const sampleFields=await request(samplePath+"/check?version="+attachment.id,admin,{});
console.log("Sample PDF field comparison",sampleFields);
if (process.argv.includes("--require-ocr")) {
  assert.deepEqual(sampleFields,{Name:true,Branch:true,Service:true,Badge:true});
}

{
  const medical=await login(163);
  const duty=async status=>request("/responder/availability",medical,{status},"PUT");
  const search=async ()=>(await request("/responder/search?query=SIM-163",police)).data;
  const [target]=await search();
  assert.equal(target.badgeNumber,"SIM-163");
  assert.ok(!target.email && !target.phone);
  const invites=async actor=>(await request("/responder/pending-alerts",actor)).data;
  const entry=(await invites(police)).find(row=>row.status==="WAITING" && row.responderStatus==="PENDING");
  assert.ok(entry);
  const alertId=entry.id;
  const handoff={alertId,responderIds:[target.id]};
  await duty("OFF_DUTY");
  assert.equal((await search()).length,0);
  await request("/responder/forward-alert",police,handoff,"PUT",409);
  await duty("AVAILABLE");
  for(const count of [1,0]) {
    assert.equal((await request("/responder/forward-alert",police,handoff,"PUT")).forwardedCount,count);
  }
  await request("/responder/accept-alert",police,{alertId},"PUT",409);
  await request("/responder/alert-details/"+alertId,police,undefined,"GET",404);
  assert.ok((await invites(medical)).find(row=>row.id===alertId)?.forwarded);
  await duty("BUSY");
  await request("/responder/accept-alert",medical,{alertId},"PUT",409);
  await duty("AVAILABLE");
  await request("/responder/accept-alert",medical,{alertId},"PUT");
  await request("/responder/alert-details/"+alertId,medical);
  await request("/responder/cancel-alert",medical,{alertId},"PUT");
  await request("/responder/alert-details/"+alertId,medical,undefined,"GET",404);
  const history=(await request("/responder/my-alerts",medical)).data.find(row=>row.id===alertId);
  assert.equal(history.status,"WAITING");
  assert.ok(!history.userFullName && !history.latitude);
  console.log("Responder duty, forwarding, retries, withdrawal and access expiry passed");
}
