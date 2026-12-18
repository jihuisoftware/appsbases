export const accept='.txt,.md,.csv,.json,.log,.pdf,.docx,.xlsx'

async function pdf(bytes:Uint8Array){
  const engine=await import('pdfjs-dist')
  engine.GlobalWorkerOptions.workerSrc=(await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  const job=engine.getDocument({data:bytes,useWorkerFetch:false})
  try{
    const doc=await job.promise
    if(doc.numPages>80)throw Error('请先截取 80 页以内的内容')
    let text=''
    for(let i=1;i<=doc.numPages;i++){
      const page=await doc.getPage(i)
      const data=await page.getTextContent()
      text+=data.items.map(item=>'str' in item?item.str+(item.hasEOL?'\n':' '):'').join('')+'\n'
      if(text.length>32000)throw Error('文本过长，请拆分文件')
      page.cleanup()
    }
    return text
  }finally{await job.destroy()}
}
async function office(bytes:Uint8Array,word:boolean){
  const {Unzip,UnzipInflate}=await import('fflate')
  const entries=new Map<string,string>()
  let size=0
  const zip=new Unzip(file=>{
    const include=word?file.name==='word/document.xml':/^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/.test(file.name)
    if(!include)return
    if(entries.size>=40)throw Error('工作表过多')
    const decoder=new TextDecoder()
    let text=''
    file.ondata=(error,chunk,final)=>{
      if(error)throw error
      size+=chunk.length
      if(size>8*1024*1024)throw Error('解压后的内容过大')
      text+=decoder.decode(chunk,{stream:!final})
      if(final)entries.set(file.name,text)
    }
    file.start()
  })
  zip.register(UnzipInflate)
  for(let i=0;i<bytes.length;i+=4096)zip.push(bytes.slice(i,i+4096),i+4096>=bytes.length)
  function parse(xml:string){
    if(/<!DOCTYPE/i.test(xml))throw Error('不支持此 XML 格式')
    const dom=new DOMParser().parseFromString(xml,'application/xml')
    if(dom.querySelector('parsererror'))throw Error('文件结构不完整')
    return dom
  }
  const elements=(root:Document|Element,tag:string)=>Array.from(root.getElementsByTagNameNS('*',tag))
  const read=(el:Element)=>elements(el,'t').map(t=>t.textContent).join('')
  if(word)return elements(parse(entries.get('word/document.xml')||''),'p').map(read).join('\n')
  const shared=elements(parse(entries.get('xl/sharedStrings.xml')||'<sst/>'),'si').map(read)
  let output=''
  for(const [name,xml] of entries){
    if(!name.startsWith('xl/worksheets/'))continue
    output+='\n'+name+'\n'
    for(const row of elements(parse(xml),'row')){
      for(const cell of elements(row,'c')){
        const value=elements(cell,'v')[0]?.textContent
        output+=(cell.getAttribute('r')||'')+'='+(cell.getAttribute('t')==='s'?shared[Number(value)]??'':value??read(cell))+' '
        if(output.length>32000)throw Error('表格过长，请拆分文件')
      }
      output+='\n'
    }
  }
  return output
}

export async function readFile(file:File,limit:number){
  if(file.size>5*1024*1024)throw Error('文件不能超过 5 MiB')
  const ext='.'+file.name.split('.').at(-1)?.toLowerCase()
  if(!accept.split(',').includes(ext))throw Error('不支持此文件类型')
  const bytes=new Uint8Array(await file.arrayBuffer())
  const raw=ext==='.pdf'?await pdf(bytes):ext==='.docx'||ext==='.xlsx'?await office(bytes,ext==='.docx'):
    new TextDecoder('utf-8',{fatal:true}).decode(bytes)
  const content=raw.trim()
  if(!content || content.includes('\0'))throw Error('未提取到文本，扫描件请先识别文字')
  if(content.length>limit)throw Error('正文超过 '+limit+' 字符，请拆分后上传')
  return {name:Array.from(file.name).slice(0,60).join(''),content}
}
