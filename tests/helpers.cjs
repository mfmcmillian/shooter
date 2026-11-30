const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript')
exports.load=(file,imports={})=>{const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports,Math,Array,String,console,require:name=>{if(!(name in imports))throw Error('Unexpected import '+name);return imports[name]}});return exports}
exports.glb=file=>{const b=fs.readFileSync(file);return JSON.parse(b.toString('utf8',20,20+b.readUInt32LE(12)))}
// Evaluate static GLB hierarchy bounds, including nested scale and mirrored parents.
exports.worldBounds=j=>{
 const identity=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]
 const multiply=(a,b)=>Array.from({length:16},(_,i)=>{const r=i%4,c=Math.floor(i/4);return [0,1,2,3].reduce((sum,k)=>sum+a[k*4+r]*b[c*4+k],0)})
 function local(n){
  if(n.matrix)return n.matrix
  const [x,y,z,w]=n.rotation||[0,0,0,1],[sx,sy,sz]=n.scale||[1,1,1],[tx,ty,tz]=n.translation||[0,0,0]
  return [(1-2*y*y-2*z*z)*sx,(2*x*y+2*z*w)*sx,(2*x*z-2*y*w)*sx,0,(2*x*y-2*z*w)*sy,(1-2*x*x-2*z*z)*sy,(2*y*z+2*x*w)*sy,0,(2*x*z+2*y*w)*sz,(2*y*z-2*x*w)*sz,(1-2*x*x-2*y*y)*sz,0,tx,ty,tz,1]
 }
 const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity]
 function visit(index,parent){
  const n=j.nodes[index],m=multiply(parent,local(n))
  if(n.mesh!==undefined)for(const primitive of j.meshes[n.mesh].primitives){
   const a=j.accessors[primitive.attributes.POSITION]
   for(let mask=0;mask<8;mask++){
    const p=[0,1,2].map(i=>(mask&(1<<i)?a.max:a.min)[i])
    for(let i=0;i<3;i++){const v=m[i]*p[0]+m[4+i]*p[1]+m[8+i]*p[2]+m[12+i];min[i]=Math.min(min[i],v);max[i]=Math.max(max[i],v)}
   }
  }
  for(const child of n.children||[])visit(child,m)
 }
 for(const root of j.scenes[j.scene||0].nodes)visit(root,identity)
 return {min,max}
}
