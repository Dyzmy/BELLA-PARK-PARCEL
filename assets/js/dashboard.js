// BELLA PARK — paper-style daily parcel report. Authentication and Supabase remain enabled.
const SUPABASE_URL="https://xudgvklvdonsyjeendkj.supabase.co";
const SUPABASE_PUBLISHABLE_KEY="sb_publishable_Q7mDg46N_FP9_bPdrsRSLQ_sJY28ppU";
const client=window.supabase.createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY);
const $=id=>document.getElementById(id);
let signedInUser=null;

function dateParts(value){
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kuala_Lumpur",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(value));
  return Object.fromEntries(parts.map(p=>[p.type,p.value]));
}
function dateKey(value){const p=dateParts(value);return p.year+"-"+p.month+"-"+p.day;}
function formatDate(key){const [y,m,d]=key.split("-");return d+"/"+m+"/"+y.slice(-2);}
function countValid(records){return records.reduce((sum,r)=>sum+r.parcelDetails.filter(p=>p.review_status!=="pangkah"&&p.delivery_status!=="cancelled").length,0);}
function showLogin(message=""){
  $("login-screen").style.display="block";
  $("report").style.display="none";
  $("login-message").textContent=message;
}
async function loadReport(){
  const {data:{user},error:userError}=await client.auth.getUser();
  if(userError)throw userError;
  if(!user){showLogin("Sila log masuk.");return;}
  signedInUser=user;
  const {data:profile,error:profileError}=await client.from("staff_profiles")
    .select("user_id,role,is_active").eq("user_id",user.id).maybeSingle();
  if(profileError)throw profileError;
  if(!profile||profile.is_active===false||!["admin","scanner","viewer"].includes(profile.role)){
    await client.auth.signOut();showLogin("Akaun staf tidak aktif atau tiada kebenaran.");return;
  }
  const {data:sessions,error:sessionError}=await client.from("pickup_sessions")
    .select("id,picked_up_at,created_by").order("picked_up_at",{ascending:false}).limit(1000);
  if(sessionError)throw sessionError;
  const allowedSessions=(sessions||[]).filter(s=>profile.role==="admin"||s.created_by===user.id);
  const sessionIds=allowedSessions.map(s=>s.id);
  let parcels=[];
  let operations=[];
  if(sessionIds.length){
    const table=profile.role==="admin"?"parcel_records":"parcel_records_masked";
    const columns=profile.role==="admin"?"id,session_id,created_at":"id,session_id,created_at";
    const {data:parcelData,error:parcelError}=await client.from(table).select(columns).in("session_id",sessionIds).limit(5000);
    if(parcelError)throw parcelError;
    parcels=parcelData||[];
    const parcelIds=parcels.map(p=>p.id);
    if(parcelIds.length){
      const {data:ops,error:opsError}=await client.from("parcel_operations").select("parcel_id,delivery_status,review_status").in("parcel_id",parcelIds);
      if(opsError)throw opsError;
      operations=ops||[];
    }
  }
  const opById=new Map(operations.map(o=>[o.parcel_id,o]));
  const bySession=new Map();
  for(const p of parcels){
    if(!bySession.has(p.session_id))bySession.set(p.session_id,[]);
    const op=opById.get(p.id)||{delivery_status:"pickup",review_status:"right"};
    bySession.get(p.session_id).push({review_status:op.review_status,delivery_status:op.delivery_status});
  }
  const records=allowedSessions.map(s=>{
    const p=dateParts(s.picked_up_at);
    return {dateKey:dateKey(s.picked_up_at),minutes:Number(p.hour)*60+Number(p.minute),parcelDetails:bySession.get(s.id)||[]};
  });
  const months=[...new Set(records.map(r=>r.dateKey.slice(0,7)))].sort().reverse();
  const month=months[0]||new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kuala_Lumpur",year:"numeric",month:"2-digit"}).format(new Date());
  const [year,monthNumber]=month.split("-").map(Number);
  const daysInMonth=new Date(year,monthNumber,0).getDate();
  const rows=[];
  for(let day=1;day<=daysInMonth;day++){
    const key=year+"-"+String(monthNumber).padStart(2,"0")+"-"+String(day).padStart(2,"0");
    const dayRecords=records.filter(r=>r.dateKey===key);
    const pagi=countValid(dayRecords.filter(r=>r.minutes>=540&&r.minutes<=780));
    const petang=countValid(dayRecords.filter(r=>r.minutes>=840&&r.minutes<=1050));
    rows.push("<tr><td>"+formatDate(key)+"</td><td>"+pagi+"</td><td>"+petang+"</td><td>"+(pagi+petang)+"</td></tr>");
  }
  $("report-body").innerHTML=rows.join("");
  $("login-screen").style.display="none";
  $("report").style.display="block";
}
$("login-form").addEventListener("submit",async e=>{
  e.preventDefault();
  const button=$("login-button");
  button.disabled=true;button.textContent="SEDANG LOG MASUK...";
  $("login-message").textContent="";
  const identity=$("login-identity").value.trim();
  try{
    let error=null;
    if(identity.includes("@")){
      ({error}=await client.auth.signInWithPassword({email:identity,password:$("login-password").value}));
    }else{
      const result=await client.functions.invoke("login-by-username",{body:{username:identity.toLowerCase(),password:$("login-password").value}});
      error=result.error;
      if(!error&&result.data?.session){
        const set=await client.auth.setSession({access_token:result.data.session.access_token,refresh_token:result.data.session.refresh_token});
        error=set.error;
      }else if(!error)error=new Error(result.data?.error||"Log masuk gagal.");
    }
    if(error)throw error;
    await loadReport();
  }catch(err){
    let message=err.message||"Log masuk gagal. Semak username dan password.";
    if(err.context&&typeof err.context.json==="function"){try{const detail=await err.context.json();if(detail?.error)message=detail.error;}catch(_){}}
    showLogin(message);
  }finally{button.disabled=false;button.textContent="LOG MASUK";}
});
(async()=>{
  const {data:{session}}=await client.auth.getSession();
  if(!session){showLogin();return;}
  try{await loadReport();}catch(err){showLogin("Data belum dapat dimuatkan. Sila muat semula atau log masuk semula.");console.error(err);}
})();
