

const fs = require('node:fs')
const path = require('node:path')
const file = path.join(__dirname,'../x-watch/posts.json')
const token = process.env.X_BEARER_TOKEN
let db = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8')) : {posts:[]}
let busy=false, error=''
async function api(route) {
  const r=await fetch('https://api.x.com/2/'+route,{
    headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(25000)
  })
  if(!r.ok) throw Error('X API '+r.status+'，请检查令牌、额度或速率限制')
  const result=await r.json()
  if(result.errors?.length) throw Error('X 返回不完整，请稍后重试')
  return result
}
async function sync(){
  if(!token || busy) return
  busy=true
  error=''
  try{
    const uid=db.uid || (await api('users/by/username/jackli727')).data.id
    const map=new Map(db.posts.map(p=>[p.id,p]))
    const q=new URLSearchParams({max_results:'100','tweet.fields':'created_at,note_tweet,referenced_tweets'})
    if(db.posts.length) q.set('since_id',db.posts[0].id)
    for(;;){
      const page=await api('users/'+uid+'/tweets?'+q)
      for(const p of page.data||[]){
        const types=p.referenced_tweets?.map(t=>t.type)||[]
        map.set(p.id,{id:p.id,date:p.created_at,text:p.note_tweet?.text||p.text,
          type:types.includes('retweeted')?'转发':types.includes('replied_to')?'回复':types.includes('quoted')?'引用':'原创'})
      }
      if(!page.meta.next_token) break
      q.set('pagination_token',page.meta.next_token)
    }
    const next={uid,time:new Date(),posts:[...map.values()].sort((a,b)=>Number(BigInt(b.id)-BigInt(a.id)))}
    if(db.time && next.posts.length===db.posts.length) return
    fs.writeFileSync(file+'.tmp',JSON.stringify(next))
    fs.renameSync(file+'.tmp',file)
    db=next
  }catch(e){error=e.message}
  finally{busy=false}
}
sync().then(()=>{
  if(!token || error){
    console.error(error || 'Missing token')
    process.exitCode=1
  }
})
