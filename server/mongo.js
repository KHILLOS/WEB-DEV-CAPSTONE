import { MongoClient } from 'mongodb'

const client = new MongoClient(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017', { serverSelectionTimeoutMS: 10000 })
await client.connect()
export const db = client.db(process.env.MONGODB_DB || 'med_health_locker')
const c = name => db.collection(name)
const timestamp = () => new Date().toISOString().slice(0,19).replace('T',' ')
const noId = { _id: 0 }
const select = keys => ({ _id: 0, ...Object.fromEntries(keys.split(' ').map(k => [k,1])) })
const reportFields = select('id file_name mime size report_type status created_at')
const userFields = select('id email name phone age role created_at last_login')
const notifFields = select('id title body read created_at')
const aiFields = select('role text created_at')
const all = (name, filter = {}, projection = noId, sort = {id: -1}, limit = 0, offset = 0) => c(name).find(filter,{projection}).sort(sort).skip(Math.max(0, Math.trunc(offset))).limit(Math.max(0, Math.trunc(limit))).toArray()
const one = (name, filter) => c(name).findOne(filter,{projection:noId})
const count = async (name, filter = {}) => ({c: await c(name).countDocuments(filter)})
const update = (name, filter, fields, inc) => c(name).updateOne(filter, {$set:fields,...(inc?{$inc:inc}:{})})
const remove = (name, filter) => c(name).deleteOne(filter)
async function insert(name, fields, numeric = true) {
  let id = fields.id
  if (numeric) {
    const counter = await c('counters').findOneAndUpdate({_id:name},{$inc:{seq:1}},{upsert:true,returnDocument:'after'})
    id = counter.seq
  }
  await c(name).insertOne({created_at:timestamp(), ...fields, id})
  return {lastInsertRowid:id}
}
async function addUser(email,password_hash,name,role,phone='') {
  return insert('users',{email,password_hash,name,role,phone,age:'',last_login:null,token_version:0,email_verified:email.startsWith('phone:')?1:0,mfa_secret:'',mfa_enabled:0,mfa_last_at:0})
}
for (const name of ['users','reports','consult_requests','notifications','ai_messages','audit_log','auth_tokens']) await c(name).createIndex({id:1},{unique:true})
await c('users').createIndex({email:1},{unique:true})
await c('users').createIndex({phone:1},{unique:true,partialFilterExpression:{phone:{$gt:''}}})
for (const name of ['reports','consult_requests','notifications','ai_messages','audit_log','auth_tokens']) await c(name).createIndex({user_id:1,created_at:-1})
await c('users').createIndex({role:1})
await c('otp_codes').createIndex({phone:1},{unique:true})
await c('otp_codes').createIndex({expires_at:1})
await c('auth_tokens').createIndex({kind:1,token_hash:1},{unique:true})
await c('auth_tokens').createIndex({expires_at:1})
const searchFields = {reports:['file_name','report_type'],consult_requests:['doctor_name','reason'],notifications:['title','body']}
function searchFilter(name,q,user_id) {
  const terms = String(q).replace(/\*$/,'').trim().split(/\s+/).filter(Boolean).map(t=>t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'))
  return {...(user_id==null?{}:{user_id}), ...(terms.length?{$and:terms.map(t=>({$or:searchFields[name].map(field=>({[field]:{$regex:t,$options:'i'}}))}))}:{})}
}
export const searchCount = (name,q,user_id) => count(name,searchFilter(name,q,user_id))
async function withUsers(rows, includeName=true) {
  const ids=[...new Set(rows.map(r=>r.user_id).filter(x=>x!=null))]
  const users=await c('users').find({id:{$in:ids}},{projection:select('id name email')}).toArray()
  const map=new Map(users.map(u=>[u.id,u]))
  return rows.map(r=>({...r,...(includeName?{user_name:map.get(r.user_id)?.name??null}:{}),user_email:map.get(r.user_id)?.email??null}))
}
const method = (kind,fn) => ({[kind]:fn})
const g = fn=>method('get',fn), a=fn=>method('all',fn), r=fn=>method('run',fn)
const page=(name,filter,projection,sort,l,o)=>all(name,filter,projection,sort,l,o)
export const stmt = {
  userByEmail:g(email=>one('users',{email})), userById:g(id=>one('users',{id})), userByPhone:g(phone=>one('users',{phone})),
  insertUser:r(addUser), updateUser:r((name,phone,age,id)=>update('users',{id},{name,phone,age})),
  updateUserPass:r((password_hash,id)=>update('users',{id},{password_hash})), updateLastLogin:r(id=>update('users',{id},{last_login:timestamp()})),
  countUsers:g(()=>count('users')), countAdmins:g(()=>count('users',{role:'admin'})),
  allUsersAdmin:a(async(l,o)=>Promise.all((await page('users',{},userFields,{id:1},l,o)).map(async u=>({...u,reports:(await count('reports',{user_id:u.id})).c})))),
  reportsByUser:a((user_id,l,o)=>page('reports',{user_id},reportFields,{created_at:-1,id:-1},l,o)),
  insertReport:r((id,user_id,file_name,stored_name,mime,size,report_type,status)=>insert('reports',{id,user_id,file_name,stored_name,mime,size,report_type,status},false)),
  reportById:g(id=>one('reports',{id})), deleteReport:r(id=>remove('reports',{id})), countUserReports:g(user_id=>count('reports',{user_id})),
  adminReports:a(async(l,o)=>withUsers(await page('reports',{}, {...reportFields,user_id:1},{created_at:-1,id:-1},l,o))),
  countAllReports:g(()=>count('reports')), totalStorage:g(async()=>({c:(await c('reports').aggregate([{$group:{_id:null,total:{$sum:'$size'}}}]).toArray())[0]?.total??0})),
  searchReports:a((q,user_id,l,o)=>page('reports',searchFilter('reports',q,user_id),reportFields,{created_at:-1,id:-1},l,o)),
  searchReportsAdmin:a(async(q,l,o)=>withUsers(await page('reports',searchFilter('reports',q),{...reportFields,user_id:1},{created_at:-1,id:-1},l,o))),
  consultsByUser:a((user_id,l,o)=>page('consult_requests',{user_id},noId,{id:-1},l,o)),
  insertConsult:r((user_id,doctor_id,doctor_name,date,time,reason)=>insert('consult_requests',{user_id,doctor_id,doctor_name,date,time,reason,status:'pending'})),
  consultById:g(id=>one('consult_requests',{id})), updateConsultStatus:r((status,id)=>update('consult_requests',{id},{status})),
  adminConsults:a(async(l,o)=>withUsers(await page('consult_requests',{},noId,{id:-1},l,o))),
  countUserConsults:g(user_id=>count('consult_requests',{user_id})), countAllConsults:g(()=>count('consult_requests')),
  searchConsults:a((q,user_id,l,o)=>page('consult_requests',searchFilter('consult_requests',q,user_id),noId,{id:-1},l,o)),
  notificationsByUser:a((user_id,l,o)=>page('notifications',{user_id},notifFields,{id:-1},l,o)),
  insertNotification:r((user_id,title,body)=>insert('notifications',{user_id,title,body,read:0})), markAllRead:r(user_id=>c('notifications').updateMany({user_id},{$set:{read:1}})),
  countUnread:g(user_id=>count('notifications',{user_id,read:0})), countAllNotifications:g(()=>count('notifications')),
  searchNotifications:a((q,user_id,l,o)=>page('notifications',searchFilter('notifications',q,user_id),noId,{id:-1},l,o)),
  aiHistory:a(user_id=>all('ai_messages',{user_id},aiFields,{id:1},100)), insertAiMsg:r((user_id,role,text)=>insert('ai_messages',{user_id,role,text})), countAiMessages:g(()=>count('ai_messages')),
  otpByPhone:g(phone=>one('otp_codes',{phone})), upsertOtp:r((phone,code_hash,expires_at)=>c('otp_codes').updateOne({phone},{$set:{code_hash,expires_at,attempts:0,created_at:timestamp()}},{upsert:true})),
  incrementOtpAttempts:r(phone=>c('otp_codes').updateOne({phone},{$inc:{attempts:1}})), deleteOtp:r(phone=>remove('otp_codes',{phone})), cleanupExpiredOtp:r(now=>c('otp_codes').deleteMany({expires_at:{$lt:now}})),
  insertAudit:r((user_id,action,detail,ip)=>insert('audit_log',{user_id,action,detail,ip})), adminAudit:a(async(l,o)=>withUsers(await page('audit_log',{},noId,{id:-1},l,o),false)), countAudit:g(()=>count('audit_log')),
}
export const extra = {
  invalidateTokens:(user_id,kind)=>c('auth_tokens').updateMany({user_id,kind,used:0},{$set:{used:1}}),
  addToken:(user_id,kind,token_hash,expires_at)=>insert('auth_tokens',{user_id,kind,token_hash,expires_at,used:0}),
  consumeToken:(kind,token_hash)=>c('auth_tokens').findOneAndUpdate({kind,token_hash,used:0,expires_at:{$gte:Date.now()}},{$set:{used:1}},{returnDocument:'before',projection:noId}),
  cleanupTokens:now=>c('auth_tokens').deleteMany({$or:[{expires_at:{$lt:now}},{used:1}]}),
  userIds:()=>all('users',{},select('id'),{id:1}),
  setMfaTime:(mfa_last_at,id)=>update('users',{id},{mfa_last_at}),
  setPhone:(phone,id)=>update('users',{id},{phone}),
  addPhoneUser:(email,hash,name,phone,role)=>addUser(email,hash,name,role,phone),
  setVersion:(token_version,id)=>update('users',{id},{token_version}),
  verifyEmail:id=>update('users',{id},{email_verified:1}),
  setupMfa:(mfa_secret,id)=>update('users',{id},{mfa_secret,mfa_enabled:0}),
  enableMfa:(mfa_last_at,id)=>update('users',{id},{mfa_enabled:1,mfa_last_at}),
  disableMfa:id=>update('users',{id},{mfa_enabled:0,mfa_secret:'',mfa_last_at:0}),
  exportReports:user_id=>all('reports',{user_id},reportFields,{created_at:-1}),
  exportConsults:user_id=>all('consult_requests',{user_id},select('doctor_name date time reason status created_at')),
  exportNotifications:user_id=>all('notifications',{user_id},select('title body read created_at')),
  exportAi:user_id=>all('ai_messages',{user_id},aiFields,{id:1}),
  userFiles:user_id=>all('reports',{user_id},select('stored_name')),
  async deleteUser(id) {
    await remove('users',{id})
    await Promise.all(['reports','consult_requests','notifications','ai_messages','auth_tokens'].map(name=>c(name).deleteMany({user_id:id})))
    await c('otp_codes').deleteOne({phone:`del:${id}`})
  },
  setRole:(role,id)=>update('users',{id},{role},{token_version:1}),
}
