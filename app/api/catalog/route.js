import * as XLSX from "xlsx";
import {queue} from "../../../lib/screen-storage.js";
import {buildCatalog,readCatalogObservations,catalogQuery,catalogPage,filterCatalog,catalogTable,CATALOG_EXPORT_SIZE} from "../../../lib/lead-catalog.js";
import {requireProductPermission} from "../../../lib/product-access.js";
import {reserveProductRead,freeMode} from "../../../lib/resource-guard.js";
export const dynamic="force-dynamic";
export const runtime="nodejs";
const noStore={"cache-control":"private, no-store"};
const maxBytes=3500000;
export async function GET(req){
 try{
  const params=new URL(req.url).searchParams,q=catalogQuery(params),format=params.get("export");
  if(format&&!["csv","xlsx"].includes(format))return Response.json({error:"Unknown export format."},{status:400,headers:noStore});
  const access=await requireProductPermission(req,format?'export':'read');if(access.error)return access.error;
  const db=await queue();
  if(freeMode()&&!db.catalogPage)return Response.json({error:"The paginated database connection is unavailable. Directory reads are paused to protect the free plan."},{status:503,headers:noStore});
  const limited=await reserveProductRead(db,format?maxBytes:150000);if(limited)return limited;
  let result;
  if(db.catalogPage)result=await (format?db.catalogExport(q):db.catalogPage(q));
  else{
   const leads=buildCatalog(await readCatalogObservations(db));
   if(!format)result=catalogPage(leads,q);
   else{const filtered=filterCatalog(leads,q),page=Math.min(q.page,Math.max(0,Math.ceil(filtered.length/CATALOG_EXPORT_SIZE)-1));result={rows:filtered.slice(page*CATALOG_EXPORT_SIZE,(page+1)*CATALOG_EXPORT_SIZE),page,total:filtered.length};}
  }
  if(result.oversized)return Response.json({error:"These results exceed the safe transfer limit. Narrow the filters and try again."},{status:413,headers:noStore});
  if(!format){
   const body=JSON.stringify({...result,exportPageSize:CATALOG_EXPORT_SIZE});
   if(Buffer.byteLength(body)>150000)return Response.json({error:"This directory page exceeds the safe transfer limit. Narrow the filters or open individual job evidence."},{status:413,headers:noStore});
   return new Response(body,{headers:{...noStore,'content-type':'application/json'}});
  }
  const {head,rows}=catalogTable(result.rows);
  const quote=v=>'"'+String(v).replace(/"/g,'""')+'"';
  const csv="\uFEFF"+[head,...rows].map(r=>r.map(quote).join(",")).join("\r\n");
  if(Buffer.byteLength(csv)>maxBytes)return Response.json({error:"Export exceeds the 3.5 MB free-resource safety limit. Narrow the filters and try again."},{status:413,headers:noStore});
  const filename=`warpbay-lead-directory-part-${result.page+1}`;
  const headers={...noStore,'x-export-page':String(result.page),'x-export-total':String(result.total),'x-export-page-size':String(CATALOG_EXPORT_SIZE)};
  if(format==="xlsx"){
   if(rows.some(r=>r.some(v=>v.length>32767)))return Response.json({error:"A cell exceeds the Excel length limit; use CSV."},{status:422,headers:noStore});
   const book=XLSX.utils.book_new(),sheet=XLSX.utils.aoa_to_sheet([head,...rows]);sheet["!autofilter"]={ref:sheet["!ref"]};
   XLSX.utils.book_append_sheet(book,sheet,"Unique companies");
   const body=XLSX.write(book,{type:"buffer",bookType:"xlsx",compression:true});
   if(body.length>maxBytes)return Response.json({error:"Export exceeds the 3.5 MB safety limit. Narrow the filters."},{status:413,headers:noStore});
   return new Response(body,{headers:{...headers,"content-type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","content-disposition":`attachment; filename="${filename}.xlsx"`}});
  }
  return new Response(csv,{headers:{...headers,"content-type":"text/csv; charset=utf-8","content-disposition":`attachment; filename="${filename}.csv"`}});
 }catch(e){
  console.error("catalog",e.code||e.name);
  if(e.code==='57014')return Response.json({error:"Directory query paused at its resource time limit. Try again later; larger data may need an indexed roll-up."},{status:503,headers:{...noStore,'retry-after':'60'}});
  return Response.json({error:e instanceof RangeError?e.message:"Could not load the lead directory."},{status:e instanceof RangeError?413:500,headers:noStore});
 }
}
