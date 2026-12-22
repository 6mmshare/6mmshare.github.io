const fs = require('node:fs')
const file = require('node:path').join(__dirname,'../x-watch/posts.json')
const wait = require('node:timers/promises').setTimeout
async function get(url,accept){
  const r=await fetch(url,{
    headers:{accept,'user-agent':'XWatch/1.0 (+https://6mmshare.github.io/x-watch/)'},
    signal:AbortSignal.timeout(20000)
  })
  if(!r.ok) throw Object.assign(Error(new URL(url).hostname+' HTTP '+r.status),{status:r.status})
  return r
}
function readFeed(xml,author){
  const items=new Map()
  for(const [item] of xml.matchAll(/<item>[\s\S]*?<\/item>/g)){
    const [,name,id]=item.match(/<link>https:\/\/teapawt\.org\/(\w+)\/status\/(\d{17,20})<\/link>/i)||[]
    const creator=item.match(/<dc:creator>@(\w+)<\/dc:creator>/)?.[1]
    const title=item.match(/<title>([\s\S]*?)<\/title>/)?.[1]
    const time=Date.parse(item.match(/<pubDate>(.*?)<\/pubDate>/)?.[1])
    if(name?.toLowerCase()!==author.toLowerCase() || creator?.toLowerCase()!==author.toLowerCase() ||
       !title || !Number.isFinite(time) || !item.includes('>'+id+'</guid>')) continue
    const text=title.replace(/^Pinned: /,'').replace(/&(amp|quot|apos|lt|gt|#39);/g,
      (_,k)=>({amp:'&',quot:'"',apos:"'",lt:'<',gt:'>','#39':"'"})[k])
    items.set(id,{author,id,date:new Date(time).toISOString(),text,type:'订阅摘要'})
  }
  return items
}
async function collect(map,author,uid){
  const before=map.size
  const base='https://teapawt.org/'+author
  let feed=new Map(),blocked=false
  try{
    feed=readFeed(await (await get(base+'/rss','application/rss+xml')).text(),author)
  }catch(e){
    console.warn(author,e.message)
    blocked=[403,429].includes(e.status)
  }
  const ids=new Set(feed.keys())
  let timeline=false
  for(const url of [base+'/with_replies','https://nitter.tiekoetter.is/'+author]){
    if(url.startsWith(base)&&blocked) continue
    try{
      const html=await (await get(url,'text/html')).text()
      for(const [,name,id] of html.matchAll(/href="\/(\w+)\/status\/(\d{17,20})(?:#m)?"/gi)){
        if(name.toLowerCase()===author.toLowerCase()){ids.add(id);timeline=true}
      }
    }catch(e){console.warn(author,e.message)}
    if(ids.size) break
  }
  console.log(author,'RSS',feed.size,'timeline',timeline)
  if(!ids.size) throw Error('No posts found in public profile')
  let requests=0,missing=0,paused=false
  try{
    for(const id of [...ids].sort().reverse()){
      if(map.has(id)&&map.get(id).type!=='订阅摘要') continue
      try{
      if(paused||requests>=30) throw Error('Details deferred')
      if(requests++) await wait(1500)
      const r=await get('https://api.fxtwitter.com/'+author+'/status/'+id,'application/json')
      const {tweet:t}=await r.json()
      if(t?.id!==id || t.author?.id!==uid ||
         t.author.screen_name.toLowerCase()!==author.toLowerCase() || typeof t.text!=='string') throw Error('Invalid post '+id)
      map.set(id,{author,id,date:new Date(t.created_at).toISOString(),text:t.text,
        type:t.replying_to?'回复':t.quote?'引用':'原创'})
      }catch(e){
        console.warn(author,id,e.message)
        if([403,429].includes(e.status)||e.name==='TimeoutError') paused=true
        if(feed.has(id)) map.set(id,feed.get(id))
        if(!map.has(id)) missing++
      }
    }
  }finally{
    console.log(author,'Listed',ids.size,'Added',map.size-before)
  }
  if(missing) throw Error('Missing posts: '+missing)
  return !feed.size||!timeline
}
async function run(){
  const db=JSON.parse(fs.readFileSync(file,'utf8'))
  const checks=db.checks||{}
  const map=new Map(db.posts.map(p=>[p.id,{author:'jackli727',...p}]))
  for(const account of [['BTCKiK','1362005877058793474'],['jackli727','1252922745450401793']]){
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
