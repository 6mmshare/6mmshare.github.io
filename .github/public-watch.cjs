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
async function run(){
  const db=JSON.parse(fs.readFileSync(file,'utf8'))
  const map=new Map(db.posts.map(p=>[p.id,p]))
  const html=await (await get('https://nitter.tiekoetter.is/jackli727/with_replies','text/html')).text()
  const ids=new Set(Array.from(html.matchAll(/href="\/jackli727\/status\/(\d{17,20})(?:#m)?"/gi),m=>m[1]))
  if(!ids.size) throw Error('No posts found in public profile')
  let requests=0
  try{
    for(const id of ids){
      if(map.has(id)) continue
      if(requests>=30) break
      if(requests++) await wait(1500)
      const r=await get('https://api.fxtwitter.com/jackli727/status/'+id,'application/json')
      const {tweet:t}=await r.json()
      if(t?.id!==id || t.author?.id!=='1252922745450401793' ||
         t.author.screen_name.toLowerCase()!=='jackli727' || typeof t.text!=='string') throw Error('Invalid post '+id)
      map.set(id,{id,date:new Date(t.created_at).toISOString(),text:t.text,
        type:t.replying_to?'回复':t.quote?'引用':'原创'})
    }
  }finally{
    console.log('Listed',ids.size,'Added',map.size-db.posts.length)
    if(map.size>db.posts.length){
      const posts=[...map.values()].sort((a,b)=>Number(BigInt(b.id)-BigInt(a.id)))
      fs.writeFileSync(file+'.tmp',JSON.stringify({time:new Date(),posts}))
      fs.renameSync(file+'.tmp',file)
    }
  }
}
run().catch(e=>{console.error(e.message);process.exitCode=1})
