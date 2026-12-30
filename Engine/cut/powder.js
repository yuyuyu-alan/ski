// A four metre groomer pass is sampled close to the board. The second,
// much larger footprint of the same texture describes older turns in the
// snow. Pack relief into the fine alpha channel to keep two texture reads.
export function carveTexture(data,n) {
  const sample=(x,y)=>4*(n*y+((x%n+n)%n))
  for(let j=0;j<n;j++){
    const b=2*Math.PI*(j+.5)/n
    const seam=.018*Math.sin(b)
    // Combine the seam with the filtered corduroy before mip generation,
    // avoiding a transcendental and a narrow procedural seam per fragment.
    for(let x=0;x<n;x++){
      const i=sample(x,j),u=(x+.5)/n
      const d=Math.abs(2*u+seam-Math.floor(2*u+seam)-.5)
      const a=Math.max(0,Math.min(1,(.018-d)/.016))
      data[i+1]=128+.53*(data[i+1]-128)-66*a*a*(3-2*a)
      data[i+3]=128+.24*(data[i+3]-128)
    }
    // Each groove has a dark trough and a sunward displaced shoulder.
    // Feather the paths out so they do not tile along the entire piste.
    function cut(x,weight,width){
      const centre=x*n,first=Math.floor(centre-4*width)
      for(let k=first;k<centre+4*width;k++){
        const i=sample(k,j)+3
        const q=(k+.5-centre)/width
        const core=Math.max(0,1-q*q)
        const lip=Math.max(0,1-(q-1.34)**2*.86)
        data[i]=Math.max(0,Math.min(255,data[i]+weight*(82*lip-113*core)))
      }
    }
    const bend=.127*Math.sin(b+.22)+.023*Math.cos(2*b)
    const worn=.52+.46*Math.sin(b+.6)
    cut(.036+bend,worn,1.55)
    cut(.053+bend+.0014*Math.sin(4*b),.84*worn,1.28)
    cut(.928-.166*Math.cos(b+.58),.71-.21*Math.cos(2*b),2.36)
    cut(.141+.09*Math.cos(2*b-.2),.38+.32*Math.sin(b),1.94)
  }
}

// The terrain is fixed in world space. Interpolate direct and hemispheric
// light terms over the triangles. Shadow coverage, glints and the rider's
// projected silhouette still sample at full pixel resolution.
export function compactPowder(shader,sun) {
  shader.uniforms.powderSun={value:sun}
  const terms='varying vec3 snowLight;\n'
  shader.vertexShader=terms+'uniform vec3 powderSun;\n'+shader.vertexShader.replace(
    '#include <project_vertex>',`#include <project_vertex>
      snowLight=vec3(max(0.,dot(normal,powderSun)),.5+.5*normal.y,
        clamp(dot(transformedNormal,normalize(-mvPosition.xyz)),0.,1.));`)
  shader.fragmentShader=terms+shader.fragmentShader
    .replace('#include <shadowmap_pars_fragment>',
      '#include <shadowmap_pars_fragment>\n#include <shadowmask_pars_fragment>')
    .replace('#include <lights_lambert_fragment>','')
    .replace('#include <lights_fragment_begin>',`
      vec3 coating=diffuseColor.rgb*RECIPROCAL_PI;
      reflectedLight.directDiffuse=coating*directionalLights[0].color*(snowLight.x*getShadowMask());
      reflectedLight.indirectDiffuse=coating*mix(hemisphereLights[0].groundColor,
        hemisphereLights[0].skyColor,snowLight.y);`)
    .replace('#include <lights_fragment_maps>','')
    .replace('#include <lights_fragment_end>','')
    .replace('#include <normal_fragment_begin>','')
    .replace('#include <normal_fragment_maps>','')
}
