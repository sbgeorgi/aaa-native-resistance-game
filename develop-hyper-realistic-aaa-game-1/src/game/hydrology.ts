// Shared long-wave sampling for the ocean surface, swimmers, and the four buoyancy probes on each hull.
export const seaLevel=(x:number,z:number,t:number)=>Math.sin(x*.071+z*.021+t*.92)*.115+Math.cos(z*.097-x*.016+t*1.17)*.071
