import {currentAccount,Failure} from './auth.ts'
import type {Sql} from './db.ts'
import {text} from './fields.ts'
import {projects} from '../shared/projects.ts'
import type {Match,SearchResponse} from '../shared/console.ts'

export async function search(sql:Sql,cookie:string,query:unknown):Promise<SearchResponse>{
  const term=text(query,80)
  let actor
  if(cookie){
    try{actor=await currentAccount(sql,cookie)}
    catch(error){if(!(error instanceof Failure && error.status===401))throw error}
  }
  const results:Match[]=projects.filter(p=>[p.name,p.label,p.summary].join(' ').toLowerCase().includes(term.toLowerCase()))
    .map(p=>({kind:'应用',title:p.name,detail:p.label,path:'apps/'+p.slug+'/'}))
  async function group(kind:string,statement:string,params:string[]=[]){
    const {rows}=await sql.query<Omit<Match,'kind'>>(statement,[term,...params])
    for(const row of rows)results.push({kind,...row})
  }
  // Literal substring matching keeps punctuation (including % and _) searchable.
  await group('作品',`SELECT r.title,left(r.summary,90) AS detail,'works/'||w.id AS path
    FROM works w JOIN work_revisions r ON r.work_id=w.id AND r.version=w.published
    WHERE w.kind='work' AND strpos(lower(concat_ws(' ',r.title,r.category,r.summary)),lower($1))>0
    ORDER BY w.changed_at DESC,w.id LIMIT 10`)
  await group('站点',`SELECT s.live->>'name' AS title,'@'||s.handle AS detail,'apps/homepage/?site='||s.handle AS path
    FROM personal_sites s JOIN accounts a ON a.id=s.owner WHERE s.live IS NOT NULL AND NOT a.disabled
    AND strpos(lower(concat_ws(' ',s.handle,s.live->>'name',s.live->>'bio')),lower($1))>0 ORDER BY s.handle LIMIT 10`)
  await group('文章',`SELECT article->>'title' AS title,'@'||s.handle AS detail,
    'apps/homepage/?site='||s.handle||'&article='||(article->>'id') AS path
    FROM personal_sites s JOIN accounts a ON a.id=s.owner CROSS JOIN LATERAL jsonb_array_elements(s.live->'articles') article
    WHERE NOT a.disabled AND strpos(lower(concat_ws(' ',article->>'title',article->>'category',article->>'tags')),lower($1))>0
    ORDER BY s.reviewed_at DESC,article->>'id' LIMIT 10`)
  await group('宠物主页',`SELECT s.nickname AS title,left(s.intro,90) AS detail,'apps/pet-street/?view=square&page='||s.id AS path
    FROM pet_pages s JOIN pets p ON p.id=s.pet JOIN accounts a ON a.id=p.owner WHERE s.visible AND NOT a.disabled
    AND strpos(lower(s.nickname||' '||s.intro),lower($1))>0 ORDER BY s.nickname,s.id LIMIT 10`)
  if(actor){
    await group('文件',`SELECT f.title,CASE WHEN f.shared THEN '团队共享' ELSE '我的文件' END AS detail,
      '?view=files&file='||f.id AS path FROM hub_files f JOIN accounts a ON a.id=f.owner
      WHERE f.team_id=$2 AND (f.owner=$3 OR f.shared) AND NOT a.disabled AND strpos(lower(f.title),lower($1))>0
      ORDER BY f.created_at DESC LIMIT 10`,[actor.team_id,actor.id])
    await group('日程',`SELECT e.title,(e.starts AT TIME ZONE 'Asia/Shanghai')::date::text AS detail,
      '?view=calendar&date='||(e.starts AT TIME ZONE 'Asia/Shanghai')::date AS path FROM hub_events e JOIN accounts a ON a.id=e.owner
      WHERE e.team_id=$2 AND (e.owner=$3 OR e.shared) AND NOT a.disabled AND strpos(lower(e.title),lower($1))>0
      ORDER BY e.starts DESC LIMIT 10`,[actor.team_id,actor.id])
    await group('团队任务',`SELECT t.title,concat_ws(' · ',p.name,t.stage,t.priority,a.display_name) AS detail,
      'apps/operation-agent/?view=team&task='||t.id||'#task-'||t.id AS path
      FROM tasks t LEFT JOIN team_projects p ON p.id=t.project_id LEFT JOIN accounts a ON a.id=t.assignee
      WHERE t.team_id=$2 AND strpos(lower(concat_ws(' ',t.title,p.name,a.display_name)),lower($1))>0
      ORDER BY t.created_at DESC,t.id LIMIT 10`,[actor.team_id])
    await group('授权视频',`SELECT title,concat_ws(' · ',nullif(category,''),tags) AS detail,
      'apps/orange-streaming/?view=library&item='||id||'#media-'||id AS path FROM media_items
      WHERE team_id=$2 AND published AND (viewer IS NULL OR viewer=$3) AND (until IS NULL OR until>now())
      AND strpos(lower(concat_ws(' ',title,category,tags)),lower($1))>0 ORDER BY title,id LIMIT 10`,[actor.team_id,actor.id])
    await group('我的宠物',`SELECT name AS title,species AS detail,'apps/pet-street/?view=care&pet='||id AS path
      FROM pets WHERE owner=$2 AND strpos(lower(name||' '||species),lower($1))>0 ORDER BY name,id LIMIT 10`,[actor.id])
    await group('我的对话',`SELECT title,'托管对话' AS detail,'apps/orange-agent/?view=hosted&topic='||id AS path
      FROM hosted_topics WHERE owner=$2 AND strpos(lower(title),lower($1))>0 ORDER BY updated_at DESC,id LIMIT 10`,[actor.id])
  }
  return {results,signedIn:!!actor}
}
