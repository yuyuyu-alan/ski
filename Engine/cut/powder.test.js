import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {carveTexture,compactPowder} from './powder.js'
import {silhouette} from './silhouette.js'
import {createRider} from './rider.js'

test('grooming and tracks affect relief without changing the base noise or glints',()=>{
  const n=512,tex=new Uint8Array(4*n*n)
  for(let i=0;i<tex.length;i+=4)tex.set([i%251,128,i%173,128],i)
  const original=tex.slice()
  carveTexture(tex,n)
  let dark=0,rim=0,seams=0
  for(let i=0;i<tex.length;i+=4){
    assert.equal(tex[i],original[i])
    assert.equal(tex[i+2],original[i+2])
    if(tex[i+1]<100)seams++
    if(tex[i+3]<75)dark++
    if(tex[i+3]>165)rim++
  }
  assert.ok(dark>500&&rim>500&&seams>1000)
})

test('compact terrain retains both shadow lookups and removes the general light loop',()=>{
  const {root}=createRider(T,true,null,true)
  const sun=new T.Vector3(-1,.85,-.52).normalize()
  const {vertexShader,fragmentShader}=T.ShaderLib.lambert
  const shader={vertexShader,fragmentShader,uniforms:{}}
  silhouette(root,sun).inject(shader)
  compactPowder(shader,sun)
  assert.equal(shader.uniforms.powderSun.value,sun)
  assert.match(shader.fragmentShader,/getShadowMask\(\)/)
  assert.match(shader.fragmentShader,/texture2D\(bodyMask,sunUV\)/)
  assert.match(shader.vertexShader,/snowLight=vec3/)
  assert.doesNotMatch(shader.fragmentShader,/#include <lights_fragment_(?:maps|begin|end)>/)
})
