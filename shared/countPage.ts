export function countPage(area:string){
  void fetch('/api/operations/open',{method:'POST',headers:{'Content-Type':'application/json'},
    credentials:'omit',body:JSON.stringify({area})}).catch(()=>{})
}
