const fs = require('node:fs')
const file = require('node:path').join(__dirname,'../x-watch/posts.json')
const wait = require('node:timers/promises').setTimeout
async function get(url,accept){
  const r=await fetch(url,{
    headers:{accept,'user-agent':'XWatch/1.0 (+https://6mmshare.github.io/x-watch/)'},
    signal:AbortSignal.timeout(20000)
  })
  if(!r.ok) throw Error(new URL(url).hostname+' HTTP '+r.status)
  return r
}
async function collect(map,author,uid,suffix){
  const before=map.size
  const ids=new Set()
  let fallback=false
  for(const path of [suffix,suffix?'':'/with_replies']){
    const html=await (await get('https://nitter.tiekoetter.is/'+author+path,'text/html')).text()
    for(const [,name,id] of html.matchAll(/href="\/(\w+)\/status\/(\d{17,20})(?:#m)?"/gi)){
      if(name.toLowerCase()===author.toLowerCase()) ids.add(id)
    }
    if(ids.size) break
    fallback=true
  }
  if(!ids.size) throw Error('No posts found in public profile')
  let requests=0
  try{
    for(const id of ids){
      if(map.has(id)) continue
      if(requests>=30) throw Error('More posts pending')
      if(requests++) await wait(1500)
      const r=await get('https://api.fxtwitter.com/'+author+'/status/'+id,'application/json')
      const {tweet:t}=await r.json()
      if(t?.id!==id || t.author?.id!==uid ||
         t.author.screen_name.toLowerCase()!==author.toLowerCase() || typeof t.text!=='string') throw Error('Invalid post '+id)
      map.set(id,{author,id,date:new Date(t.created_at).toISOString(),text:t.text,
        type:t.replying_to?'回复':t.quote?'引用':'原创'})
    }
  }finally{
    console.log(author,'Listed',ids.size,'Added',map.size-before)
  }
  return fallback
}
async function run(){
  const db=JSON.parse(fs.readFileSync(file,'utf8'))
  const checks=db.checks||{}
  const map=new Map(db.posts.map(p=>[p.id,{author:'jackli727',...p}]))
  for(const account of [['BTCKiK','1362005877058793474',''],['jackli727','1252922745450401793','/with_replies']]){
    const author=account[0]
    try{
      const fallback=await collect(map,...account)
      checks[author]={success:new Date(),failed:false,fallback}
    }catch(e){
      checks[author]={success:checks[author]?.success||null,failed:true}
      console.error(author,e.message)
      process.exitCode=1
    }
  }
  const posts=[...map.values()].sort((a,b)=>Number(BigInt(b.id)-BigInt(a.id)))
  const time=map.size>db.posts.length?new Date():db.time
  fs.writeFileSync(file+'.tmp',JSON.stringify({time,checkedAt:new Date(),checks,posts}))
  fs.renameSync(file+'.tmp',file)
}
run().catch(e=>{console.error(e.message);process.exitCode=1})
