(globalThis.TURBOPACK||(globalThis.TURBOPACK=[])).push(["object"==typeof document?document.currentScript:void 0,86463,e=>{"use strict";var t=e.i(29218),a=e.i(38784);let i={name:"CopyShader",uniforms:{tDiffuse:{value:null},opacity:{value:1}},vertexShader:`

		varying vec2 vUv;

		void main() {

			vUv = uv;
			gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

		}`,fragmentShader:`

		uniform float opacity;

		uniform sampler2D tDiffuse;

		varying vec2 vUv;

		void main() {

			vec4 texel = texture2D( tDiffuse, vUv );
			gl_FragColor = opacity * texel;


		}`};var s=t;class o{constructor(){this.isPass=!0,this.enabled=!0,this.needsSwap=!0,this.clear=!1,this.renderToScreen=!1}setSize(){}render(){console.error("THREE.Pass: .render() must be implemented in derived pass.")}dispose(){}}let r=new s.Sc(-1,1,1,-1,0,1);class n extends s.ld{constructor(){super(),this.setAttribute("position",new s.ki([-1,3,0,-1,-1,0,3,-1,0],3)),this.setAttribute("uv",new s.ki([0,2,0,0,2,0],2))}}let l=new n;class c{constructor(e){this._mesh=new s.kE(l,e)}dispose(){this._mesh.geometry.dispose()}render(e){e.render(this._mesh,r)}get material(){return this._mesh.material}set material(e){this._mesh.material=e}}class h extends o{constructor(e,a="tDiffuse"){super(),this.textureID=a,this.uniforms=null,this.material=null,e instanceof t.Zg?(this.uniforms=e.uniforms,this.material=e):e&&(this.uniforms=t.SP.clone(e.uniforms),this.material=new t.Zg({name:void 0!==e.name?e.name:"unspecified",defines:Object.assign({},e.defines),uniforms:this.uniforms,vertexShader:e.vertexShader,fragmentShader:e.fragmentShader})),this._fsQuad=new c(this.material)}render(e,t,a){this.uniforms[this.textureID]&&(this.uniforms[this.textureID].value=a.texture),this._fsQuad.material=this.material,this.renderToScreen?e.setRenderTarget(null):(e.setRenderTarget(t),this.clear&&e.clear(e.autoClearColor,e.autoClearDepth,e.autoClearStencil)),this._fsQuad.render(e)}dispose(){this.material.dispose(),this._fsQuad.dispose()}}class u extends o{constructor(e,t){super(),this.scene=e,this.camera=t,this.clear=!0,this.needsSwap=!1,this.inverse=!1}render(e,t,a){let i,s,o=e.getContext(),r=e.state;r.buffers.color.setMask(!1),r.buffers.depth.setMask(!1),r.buffers.color.setLocked(!0),r.buffers.depth.setLocked(!0),this.inverse?(i=0,s=1):(i=1,s=0),r.buffers.stencil.setTest(!0),r.buffers.stencil.setOp(o.REPLACE,o.REPLACE,o.REPLACE),r.buffers.stencil.setFunc(o.ALWAYS,i,0xffffffff),r.buffers.stencil.setClear(s),r.buffers.stencil.setLocked(!0),e.setRenderTarget(a),this.clear&&e.clear(),e.render(this.scene,this.camera),e.setRenderTarget(t),this.clear&&e.clear(),e.render(this.scene,this.camera),r.buffers.color.setLocked(!1),r.buffers.depth.setLocked(!1),r.buffers.color.setMask(!0),r.buffers.depth.setMask(!0),r.buffers.stencil.setLocked(!1),r.buffers.stencil.setFunc(o.EQUAL,1,0xffffffff),r.buffers.stencil.setOp(o.KEEP,o.KEEP,o.KEEP),r.buffers.stencil.setLocked(!0)}}class d extends o{constructor(){super(),this.needsSwap=!1}render(e){e.state.buffers.stencil.setLocked(!1),e.state.buffers.stencil.setTest(!1)}}class f{constructor(e,a){if(this.renderer=e,this._pixelRatio=e.getPixelRatio(),void 0===a){let i=e.getSize(new t.wq);this._width=i.width,this._height=i.height,(a=new t.qL(this._width*this._pixelRatio,this._height*this._pixelRatio,{type:t.HN})).texture.name="EffectComposer.rt1"}else this._width=a.width,this._height=a.height;this.renderTarget1=a,this.renderTarget2=a.clone(),this.renderTarget2.texture.name="EffectComposer.rt2",this.writeBuffer=this.renderTarget1,this.readBuffer=this.renderTarget2,this.renderToScreen=!0,this.passes=[],this.copyPass=new h(i),this.copyPass.material.blending=t.A1,this.clock=new t.mR}swapBuffers(){let e=this.readBuffer;this.readBuffer=this.writeBuffer,this.writeBuffer=e}addPass(e){this.passes.push(e),e.setSize(this._width*this._pixelRatio,this._height*this._pixelRatio)}insertPass(e,t){this.passes.splice(t,0,e),e.setSize(this._width*this._pixelRatio,this._height*this._pixelRatio)}removePass(e){let t=this.passes.indexOf(e);-1!==t&&this.passes.splice(t,1)}isLastEnabledPass(e){for(let t=e+1;t<this.passes.length;t++)if(this.passes[t].enabled)return!1;return!0}render(e){void 0===e&&(e=this.clock.getDelta());let t=this.renderer.getRenderTarget(),a=!1;for(let t=0,i=this.passes.length;t<i;t++){let i=this.passes[t];if(!1!==i.enabled){if(i.renderToScreen=this.renderToScreen&&this.isLastEnabledPass(t),i.render(this.renderer,this.writeBuffer,this.readBuffer,e,a),i.needsSwap){if(a){let t=this.renderer.getContext(),a=this.renderer.state.buffers.stencil;a.setFunc(t.NOTEQUAL,1,0xffffffff),this.copyPass.render(this.renderer,this.writeBuffer,this.readBuffer,e),a.setFunc(t.EQUAL,1,0xffffffff)}this.swapBuffers()}void 0!==u&&(i instanceof u?a=!0:i instanceof d&&(a=!1))}}this.renderer.setRenderTarget(t)}reset(e){if(void 0===e){let a=this.renderer.getSize(new t.wq);this._pixelRatio=this.renderer.getPixelRatio(),this._width=a.width,this._height=a.height,(e=this.renderTarget1.clone()).setSize(this._width*this._pixelRatio,this._height*this._pixelRatio)}this.renderTarget1.dispose(),this.renderTarget2.dispose(),this.renderTarget1=e,this.renderTarget2=e.clone(),this.writeBuffer=this.renderTarget1,this.readBuffer=this.renderTarget2}setSize(e,t){this._width=e,this._height=t;let a=this._width*this._pixelRatio,i=this._height*this._pixelRatio;this.renderTarget1.setSize(a,i),this.renderTarget2.setSize(a,i);for(let e=0;e<this.passes.length;e++)this.passes[e].setSize(a,i)}setPixelRatio(e){this._pixelRatio=e,this.setSize(this._width,this._height)}dispose(){this.renderTarget1.dispose(),this.renderTarget2.dispose(),this.copyPass.dispose()}}class m extends o{constructor(e,a,i=null,s=null,o=null){super(),this.scene=e,this.camera=a,this.overrideMaterial=i,this.clearColor=s,this.clearAlpha=o,this.clear=!0,this.clearDepth=!1,this.needsSwap=!1,this._oldClearColor=new t.Es}render(e,t,a){let i,s,o=e.autoClear;e.autoClear=!1,null!==this.overrideMaterial&&(s=this.scene.overrideMaterial,this.scene.overrideMaterial=this.overrideMaterial),null!==this.clearColor&&(e.getClearColor(this._oldClearColor),e.setClearColor(this.clearColor,e.getClearAlpha())),null!==this.clearAlpha&&(i=e.getClearAlpha(),e.setClearAlpha(this.clearAlpha)),!0==this.clearDepth&&e.clearDepth(),e.setRenderTarget(this.renderToScreen?null:a),!0===this.clear&&e.clear(e.autoClearColor,e.autoClearDepth,e.autoClearStencil),e.render(this.scene,this.camera),null!==this.clearColor&&e.setClearColor(this._oldClearColor),null!==this.clearAlpha&&e.setClearAlpha(i),null!==this.overrideMaterial&&(this.scene.overrideMaterial=s),e.autoClear=o}}let p={name:"LuminosityHighPassShader",uniforms:{tDiffuse:{value:null},luminosityThreshold:{value:1},smoothWidth:{value:1},defaultColor:{value:new t.Es(0)},defaultOpacity:{value:0}},vertexShader:`

		varying vec2 vUv;

		void main() {

			vUv = uv;

			gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

		}`,fragmentShader:`

		uniform sampler2D tDiffuse;
		uniform vec3 defaultColor;
		uniform float defaultOpacity;
		uniform float luminosityThreshold;
		uniform float smoothWidth;

		varying vec2 vUv;

		void main() {

			vec4 texel = texture2D( tDiffuse, vUv );

			float v = luminance( texel.xyz );

			vec4 outputColor = vec4( defaultColor.rgb, defaultOpacity );

			float alpha = smoothstep( luminosityThreshold, luminosityThreshold + smoothWidth, v );

			gl_FragColor = mix( outputColor, texel, alpha );

		}`};class g extends o{constructor(e,a=1,s,o){super(),this.strength=a,this.radius=s,this.threshold=o,this.resolution=void 0!==e?new t.wq(e.x,e.y):new t.wq(256,256),this.clearColor=new t.Es(0,0,0),this.needsSwap=!1,this.renderTargetsHorizontal=[],this.renderTargetsVertical=[],this.nMips=5;let r=Math.round(this.resolution.x/2),n=Math.round(this.resolution.y/2);this.renderTargetBright=new t.qL(r,n,{type:t.HN}),this.renderTargetBright.texture.name="UnrealBloomPass.bright",this.renderTargetBright.texture.generateMipmaps=!1;for(let e=0;e<this.nMips;e++){let a=new t.qL(r,n,{type:t.HN});a.texture.name="UnrealBloomPass.h"+e,a.texture.generateMipmaps=!1,this.renderTargetsHorizontal.push(a);let i=new t.qL(r,n,{type:t.HN});i.texture.name="UnrealBloomPass.v"+e,i.texture.generateMipmaps=!1,this.renderTargetsVertical.push(i),r=Math.round(r/2),n=Math.round(n/2)}this.highPassUniforms=t.SP.clone(p.uniforms),this.highPassUniforms.luminosityThreshold.value=o,this.highPassUniforms.smoothWidth.value=.01,this.materialHighPassFilter=new t.Zg({uniforms:this.highPassUniforms,vertexShader:p.vertexShader,fragmentShader:p.fragmentShader}),this.separableBlurMaterials=[];let l=[3,5,7,9,11];r=Math.round(this.resolution.x/2),n=Math.round(this.resolution.y/2);for(let e=0;e<this.nMips;e++)this.separableBlurMaterials.push(this._getSeparableBlurMaterial(l[e])),this.separableBlurMaterials[e].uniforms.invSize.value=new t.wq(1/r,1/n),r=Math.round(r/2),n=Math.round(n/2);this.compositeMaterial=this._getCompositeMaterial(this.nMips),this.compositeMaterial.uniforms.blurTexture1.value=this.renderTargetsVertical[0].texture,this.compositeMaterial.uniforms.blurTexture2.value=this.renderTargetsVertical[1].texture,this.compositeMaterial.uniforms.blurTexture3.value=this.renderTargetsVertical[2].texture,this.compositeMaterial.uniforms.blurTexture4.value=this.renderTargetsVertical[3].texture,this.compositeMaterial.uniforms.blurTexture5.value=this.renderTargetsVertical[4].texture,this.compositeMaterial.uniforms.bloomStrength.value=a,this.compositeMaterial.uniforms.bloomRadius.value=.1,this.compositeMaterial.uniforms.bloomFactors.value=[1,.8,.6,.4,.2],this.bloomTintColors=[new t.cE(1,1,1),new t.cE(1,1,1),new t.cE(1,1,1),new t.cE(1,1,1),new t.cE(1,1,1)],this.compositeMaterial.uniforms.bloomTintColors.value=this.bloomTintColors,this.copyUniforms=t.SP.clone(i.uniforms),this.blendMaterial=new t.Zg({uniforms:this.copyUniforms,vertexShader:i.vertexShader,fragmentShader:i.fragmentShader,blending:t.tq,depthTest:!1,depthWrite:!1,transparent:!0}),this._oldClearColor=new t.Es,this._oldClearAlpha=1,this._basic=new t.p$,this._fsQuad=new c(null)}dispose(){for(let e=0;e<this.renderTargetsHorizontal.length;e++)this.renderTargetsHorizontal[e].dispose();for(let e=0;e<this.renderTargetsVertical.length;e++)this.renderTargetsVertical[e].dispose();this.renderTargetBright.dispose();for(let e=0;e<this.separableBlurMaterials.length;e++)this.separableBlurMaterials[e].dispose();this.compositeMaterial.dispose(),this.blendMaterial.dispose(),this._basic.dispose(),this._fsQuad.dispose()}setSize(e,a){let i=Math.round(e/2),s=Math.round(a/2);this.renderTargetBright.setSize(i,s);for(let e=0;e<this.nMips;e++)this.renderTargetsHorizontal[e].setSize(i,s),this.renderTargetsVertical[e].setSize(i,s),this.separableBlurMaterials[e].uniforms.invSize.value=new t.wq(1/i,1/s),i=Math.round(i/2),s=Math.round(s/2)}render(e,t,a,i,s){e.getClearColor(this._oldClearColor),this._oldClearAlpha=e.getClearAlpha();let o=e.autoClear;e.autoClear=!1,e.setClearColor(this.clearColor,0),s&&e.state.buffers.stencil.setTest(!1),this.renderToScreen&&(this._fsQuad.material=this._basic,this._basic.map=a.texture,e.setRenderTarget(null),e.clear(),this._fsQuad.render(e)),this.highPassUniforms.tDiffuse.value=a.texture,this.highPassUniforms.luminosityThreshold.value=this.threshold,this._fsQuad.material=this.materialHighPassFilter,e.setRenderTarget(this.renderTargetBright),e.clear(),this._fsQuad.render(e);let r=this.renderTargetBright;for(let t=0;t<this.nMips;t++)this._fsQuad.material=this.separableBlurMaterials[t],this.separableBlurMaterials[t].uniforms.colorTexture.value=r.texture,this.separableBlurMaterials[t].uniforms.direction.value=g.BlurDirectionX,e.setRenderTarget(this.renderTargetsHorizontal[t]),e.clear(),this._fsQuad.render(e),this.separableBlurMaterials[t].uniforms.colorTexture.value=this.renderTargetsHorizontal[t].texture,this.separableBlurMaterials[t].uniforms.direction.value=g.BlurDirectionY,e.setRenderTarget(this.renderTargetsVertical[t]),e.clear(),this._fsQuad.render(e),r=this.renderTargetsVertical[t];this._fsQuad.material=this.compositeMaterial,this.compositeMaterial.uniforms.bloomStrength.value=this.strength,this.compositeMaterial.uniforms.bloomRadius.value=this.radius,this.compositeMaterial.uniforms.bloomTintColors.value=this.bloomTintColors,e.setRenderTarget(this.renderTargetsHorizontal[0]),e.clear(),this._fsQuad.render(e),this._fsQuad.material=this.blendMaterial,this.copyUniforms.tDiffuse.value=this.renderTargetsHorizontal[0].texture,s&&e.state.buffers.stencil.setTest(!0),this.renderToScreen?e.setRenderTarget(null):e.setRenderTarget(a),this._fsQuad.render(e),e.setClearColor(this._oldClearColor,this._oldClearAlpha),e.autoClear=o}_getSeparableBlurMaterial(e){let a=[];for(let t=0;t<e;t++)a.push(.39894*Math.exp(-.5*t*t/(e*e))/e);return new t.Zg({defines:{KERNEL_RADIUS:e},uniforms:{colorTexture:{value:null},invSize:{value:new t.wq(.5,.5)},direction:{value:new t.wq(.5,.5)},gaussianCoefficients:{value:a}},vertexShader:`varying vec2 vUv;
				void main() {
					vUv = uv;
					gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
				}`,fragmentShader:`#include <common>
				varying vec2 vUv;
				uniform sampler2D colorTexture;
				uniform vec2 invSize;
				uniform vec2 direction;
				uniform float gaussianCoefficients[KERNEL_RADIUS];

				void main() {
					float weightSum = gaussianCoefficients[0];
					vec3 diffuseSum = texture2D( colorTexture, vUv ).rgb * weightSum;
					for( int i = 1; i < KERNEL_RADIUS; i ++ ) {
						float x = float(i);
						float w = gaussianCoefficients[i];
						vec2 uvOffset = direction * invSize * x;
						vec3 sample1 = texture2D( colorTexture, vUv + uvOffset ).rgb;
						vec3 sample2 = texture2D( colorTexture, vUv - uvOffset ).rgb;
						diffuseSum += (sample1 + sample2) * w;
						weightSum += 2.0 * w;
					}
					gl_FragColor = vec4(diffuseSum/weightSum, 1.0);
				}`})}_getCompositeMaterial(e){return new t.Zg({defines:{NUM_MIPS:e},uniforms:{blurTexture1:{value:null},blurTexture2:{value:null},blurTexture3:{value:null},blurTexture4:{value:null},blurTexture5:{value:null},bloomStrength:{value:1},bloomFactors:{value:null},bloomTintColors:{value:null},bloomRadius:{value:0}},vertexShader:`varying vec2 vUv;
				void main() {
					vUv = uv;
					gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
				}`,fragmentShader:`varying vec2 vUv;
				uniform sampler2D blurTexture1;
				uniform sampler2D blurTexture2;
				uniform sampler2D blurTexture3;
				uniform sampler2D blurTexture4;
				uniform sampler2D blurTexture5;
				uniform float bloomStrength;
				uniform float bloomRadius;
				uniform float bloomFactors[NUM_MIPS];
				uniform vec3 bloomTintColors[NUM_MIPS];

				float lerpBloomFactor(const in float factor) {
					float mirrorFactor = 1.2 - factor;
					return mix(factor, mirrorFactor, bloomRadius);
				}

				void main() {
					gl_FragColor = bloomStrength * ( lerpBloomFactor(bloomFactors[0]) * vec4(bloomTintColors[0], 1.0) * texture2D(blurTexture1, vUv) +
						lerpBloomFactor(bloomFactors[1]) * vec4(bloomTintColors[1], 1.0) * texture2D(blurTexture2, vUv) +
						lerpBloomFactor(bloomFactors[2]) * vec4(bloomTintColors[2], 1.0) * texture2D(blurTexture3, vUv) +
						lerpBloomFactor(bloomFactors[3]) * vec4(bloomTintColors[3], 1.0) * texture2D(blurTexture4, vUv) +
						lerpBloomFactor(bloomFactors[4]) * vec4(bloomTintColors[4], 1.0) * texture2D(blurTexture5, vUv) );
				}`})}}g.BlurDirectionX=new t.wq(1,0),g.BlurDirectionY=new t.wq(0,1);let x={name:"FXAAShader",uniforms:{tDiffuse:{value:null},resolution:{value:new t.wq(1/1024,1/512)}},vertexShader:`

		varying vec2 vUv;

		void main() {

			vUv = uv;
			gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

		}`,fragmentShader:`

		uniform sampler2D tDiffuse;
		uniform vec2 resolution;
		varying vec2 vUv;

		#define EDGE_STEP_COUNT 6
		#define EDGE_GUESS 8.0
		#define EDGE_STEPS 1.0, 1.5, 2.0, 2.0, 2.0, 4.0
		const float edgeSteps[EDGE_STEP_COUNT] = float[EDGE_STEP_COUNT]( EDGE_STEPS );

		float _ContrastThreshold = 0.0312;
		float _RelativeThreshold = 0.063;
		float _SubpixelBlending = 1.0;

		vec4 Sample( sampler2D  tex2D, vec2 uv ) {

			return texture( tex2D, uv );

		}

		float SampleLuminance( sampler2D tex2D, vec2 uv ) {

			return dot( Sample( tex2D, uv ).rgb, vec3( 0.3, 0.59, 0.11 ) );

		}

		float SampleLuminance( sampler2D tex2D, vec2 texSize, vec2 uv, float uOffset, float vOffset ) {

			uv += texSize * vec2(uOffset, vOffset);
			return SampleLuminance(tex2D, uv);

		}

		struct LuminanceData {

			float m, n, e, s, w;
			float ne, nw, se, sw;
			float highest, lowest, contrast;

		};

		LuminanceData SampleLuminanceNeighborhood( sampler2D tex2D, vec2 texSize, vec2 uv ) {

			LuminanceData l;
			l.m = SampleLuminance( tex2D, uv );
			l.n = SampleLuminance( tex2D, texSize, uv,  0.0,  1.0 );
			l.e = SampleLuminance( tex2D, texSize, uv,  1.0,  0.0 );
			l.s = SampleLuminance( tex2D, texSize, uv,  0.0, -1.0 );
			l.w = SampleLuminance( tex2D, texSize, uv, -1.0,  0.0 );

			l.ne = SampleLuminance( tex2D, texSize, uv,  1.0,  1.0 );
			l.nw = SampleLuminance( tex2D, texSize, uv, -1.0,  1.0 );
			l.se = SampleLuminance( tex2D, texSize, uv,  1.0, -1.0 );
			l.sw = SampleLuminance( tex2D, texSize, uv, -1.0, -1.0 );

			l.highest = max( max( max( max( l.n, l.e ), l.s ), l.w ), l.m );
			l.lowest = min( min( min( min( l.n, l.e ), l.s ), l.w ), l.m );
			l.contrast = l.highest - l.lowest;
			return l;

		}

		bool ShouldSkipPixel( LuminanceData l ) {

			float threshold = max( _ContrastThreshold, _RelativeThreshold * l.highest );
			return l.contrast < threshold;

		}

		float DeterminePixelBlendFactor( LuminanceData l ) {

			float f = 2.0 * ( l.n + l.e + l.s + l.w );
			f += l.ne + l.nw + l.se + l.sw;
			f *= 1.0 / 12.0;
			f = abs( f - l.m );
			f = clamp( f / l.contrast, 0.0, 1.0 );

			float blendFactor = smoothstep( 0.0, 1.0, f );
			return blendFactor * blendFactor * _SubpixelBlending;

		}

		struct EdgeData {

			bool isHorizontal;
			float pixelStep;
			float oppositeLuminance, gradient;

		};

		EdgeData DetermineEdge( vec2 texSize, LuminanceData l ) {

			EdgeData e;
			float horizontal =
				abs( l.n + l.s - 2.0 * l.m ) * 2.0 +
				abs( l.ne + l.se - 2.0 * l.e ) +
				abs( l.nw + l.sw - 2.0 * l.w );
			float vertical =
				abs( l.e + l.w - 2.0 * l.m ) * 2.0 +
				abs( l.ne + l.nw - 2.0 * l.n ) +
				abs( l.se + l.sw - 2.0 * l.s );
			e.isHorizontal = horizontal >= vertical;

			float pLuminance = e.isHorizontal ? l.n : l.e;
			float nLuminance = e.isHorizontal ? l.s : l.w;
			float pGradient = abs( pLuminance - l.m );
			float nGradient = abs( nLuminance - l.m );

			e.pixelStep = e.isHorizontal ? texSize.y : texSize.x;

			if (pGradient < nGradient) {

				e.pixelStep = -e.pixelStep;
				e.oppositeLuminance = nLuminance;
				e.gradient = nGradient;

			} else {

				e.oppositeLuminance = pLuminance;
				e.gradient = pGradient;

			}

			return e;

		}

		float DetermineEdgeBlendFactor( sampler2D  tex2D, vec2 texSize, LuminanceData l, EdgeData e, vec2 uv ) {

			vec2 uvEdge = uv;
			vec2 edgeStep;
			if (e.isHorizontal) {

				uvEdge.y += e.pixelStep * 0.5;
				edgeStep = vec2( texSize.x, 0.0 );

			} else {

				uvEdge.x += e.pixelStep * 0.5;
				edgeStep = vec2( 0.0, texSize.y );

			}

			float edgeLuminance = ( l.m + e.oppositeLuminance ) * 0.5;
			float gradientThreshold = e.gradient * 0.25;

			vec2 puv = uvEdge + edgeStep * edgeSteps[0];
			float pLuminanceDelta = SampleLuminance( tex2D, puv ) - edgeLuminance;
			bool pAtEnd = abs( pLuminanceDelta ) >= gradientThreshold;

			for ( int i = 1; i < EDGE_STEP_COUNT && !pAtEnd; i++ ) {

				puv += edgeStep * edgeSteps[i];
				pLuminanceDelta = SampleLuminance( tex2D, puv ) - edgeLuminance;
				pAtEnd = abs( pLuminanceDelta ) >= gradientThreshold;

			}

			if ( !pAtEnd ) {

				puv += edgeStep * EDGE_GUESS;

			}

			vec2 nuv = uvEdge - edgeStep * edgeSteps[0];
			float nLuminanceDelta = SampleLuminance( tex2D, nuv ) - edgeLuminance;
			bool nAtEnd = abs( nLuminanceDelta ) >= gradientThreshold;

			for ( int i = 1; i < EDGE_STEP_COUNT && !nAtEnd; i++ ) {

				nuv -= edgeStep * edgeSteps[i];
				nLuminanceDelta = SampleLuminance( tex2D, nuv ) - edgeLuminance;
				nAtEnd = abs( nLuminanceDelta ) >= gradientThreshold;

			}

			if ( !nAtEnd ) {

				nuv -= edgeStep * EDGE_GUESS;

			}

			float pDistance, nDistance;
			if ( e.isHorizontal ) {

				pDistance = puv.x - uv.x;
				nDistance = uv.x - nuv.x;

			} else {

				pDistance = puv.y - uv.y;
				nDistance = uv.y - nuv.y;

			}

			float shortestDistance;
			bool deltaSign;
			if ( pDistance <= nDistance ) {

				shortestDistance = pDistance;
				deltaSign = pLuminanceDelta >= 0.0;

			} else {

				shortestDistance = nDistance;
				deltaSign = nLuminanceDelta >= 0.0;

			}

			if ( deltaSign == ( l.m - edgeLuminance >= 0.0 ) ) {

				return 0.0;

			}

			return 0.5 - shortestDistance / ( pDistance + nDistance );

		}

		vec4 ApplyFXAA( sampler2D  tex2D, vec2 texSize, vec2 uv ) {

			LuminanceData luminance = SampleLuminanceNeighborhood( tex2D, texSize, uv );
			if ( ShouldSkipPixel( luminance ) ) {

				return Sample( tex2D, uv );

			}

			float pixelBlend = DeterminePixelBlendFactor( luminance );
			EdgeData edge = DetermineEdge( texSize, luminance );
			float edgeBlend = DetermineEdgeBlendFactor( tex2D, texSize, luminance, edge, uv );
			float finalBlend = max( pixelBlend, edgeBlend );

			if (edge.isHorizontal) {

				uv.y += edge.pixelStep * finalBlend;

			} else {

				uv.x += edge.pixelStep * finalBlend;

			}

			return Sample( tex2D, uv );

		}

		void main() {

			gl_FragColor = ApplyFXAA( tDiffuse, resolution.xy, vUv );

		}`},v={name:"OutputShader",uniforms:{tDiffuse:{value:null},toneMappingExposure:{value:1}},vertexShader:`
		precision highp float;

		uniform mat4 modelViewMatrix;
		uniform mat4 projectionMatrix;

		attribute vec3 position;
		attribute vec2 uv;

		varying vec2 vUv;

		void main() {

			vUv = uv;
			gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

		}`,fragmentShader:`

		precision highp float;

		uniform sampler2D tDiffuse;

		#include <tonemapping_pars_fragment>
		#include <colorspace_pars_fragment>

		varying vec2 vUv;

		void main() {

			gl_FragColor = texture2D( tDiffuse, vUv );

			// tone mapping

			#ifdef LINEAR_TONE_MAPPING

				gl_FragColor.rgb = LinearToneMapping( gl_FragColor.rgb );

			#elif defined( REINHARD_TONE_MAPPING )

				gl_FragColor.rgb = ReinhardToneMapping( gl_FragColor.rgb );

			#elif defined( CINEON_TONE_MAPPING )

				gl_FragColor.rgb = CineonToneMapping( gl_FragColor.rgb );

			#elif defined( ACES_FILMIC_TONE_MAPPING )

				gl_FragColor.rgb = ACESFilmicToneMapping( gl_FragColor.rgb );

			#elif defined( AGX_TONE_MAPPING )

				gl_FragColor.rgb = AgXToneMapping( gl_FragColor.rgb );

			#elif defined( NEUTRAL_TONE_MAPPING )

				gl_FragColor.rgb = NeutralToneMapping( gl_FragColor.rgb );

			#elif defined( CUSTOM_TONE_MAPPING )

				gl_FragColor.rgb = CustomToneMapping( gl_FragColor.rgb );

			#endif

			// color space

			#ifdef SRGB_TRANSFER

				gl_FragColor = sRGBTransferOETF( gl_FragColor );

			#endif

		}`};class w extends o{constructor(){super(),this.uniforms=t.SP.clone(v.uniforms),this.material=new t.or({name:v.name,uniforms:this.uniforms,vertexShader:v.vertexShader,fragmentShader:v.fragmentShader}),this._fsQuad=new c(this.material),this._outputColorSpace=null,this._toneMapping=null}render(e,a,i){this.uniforms.tDiffuse.value=i.texture,this.uniforms.toneMappingExposure.value=e.toneMappingExposure,(this._outputColorSpace!==e.outputColorSpace||this._toneMapping!==e.toneMapping)&&(this._outputColorSpace=e.outputColorSpace,this._toneMapping=e.toneMapping,this.material.defines={},t.v0.getTransfer(this._outputColorSpace)===t.W7&&(this.material.defines.SRGB_TRANSFER=""),this._toneMapping===t.N9?this.material.defines.LINEAR_TONE_MAPPING="":this._toneMapping===t.Gr?this.material.defines.REINHARD_TONE_MAPPING="":this._toneMapping===t.d4?this.material.defines.CINEON_TONE_MAPPING="":this._toneMapping===t.c2?this.material.defines.ACES_FILMIC_TONE_MAPPING="":this._toneMapping===t.Li?this.material.defines.AGX_TONE_MAPPING="":this._toneMapping===t.x8?this.material.defines.NEUTRAL_TONE_MAPPING="":this._toneMapping===t.lG&&(this.material.defines.CUSTOM_TONE_MAPPING=""),this.material.needsUpdate=!0),!0===this.renderToScreen?e.setRenderTarget(null):(e.setRenderTarget(a),this.clear&&e.clear(e.autoClearColor,e.autoClearDepth,e.autoClearStencil)),this._fsQuad.render(e)}dispose(){this.material.dispose(),this._fsQuad.dispose()}}var y=e.i(25280),b=e.i(74595),M=e.i(25924),z=e.i(5902),S=e.i(52199),k=e.i(38306),C=e.i(19329),D=e.i(90761),P=e.i(31467),E=e.i(26701),_=e.i(6993),T=e.i(94032),A=e.i(14217),F=e.i(21610),I=e.i(71742),N=e.i(98437),R=e.i(67578),U=e.i(52592);let B=e=>Math.min(1,Math.max(0,e)),O={hog:{tell:"snort",impact:"squeal",death:"squeal"},alano:{tell:"growl",impact:"bark",death:"yelp"},crocodile:{tell:"hiss",impact:"snap",death:"hiss"},jaguar:{tell:"growl",impact:"snarl",death:"yelp"}},L=new R.GLTFLoader().setMeshoptDecoder(U.MeshoptDecoder),V=new Map,W,j=-1/0;function G(e,a){let i=e+(a?"-lod":""),s=V.get(i);if("loading"===s||s&&"scene"in s)return s;if(s&&performance.now()-s.failedAt<3e4)return"failed";let o=W||(performance.now()-j<3e4?"failed":(W="loading",fetch("C:/Program Files/Git/aaa-native-resistance-game/creatures/creatures.json").then(e=>e.ok?e.json():Promise.reject(Error(`creatures.json ${e.status}`))).then(e=>W=e,()=>{W=void 0,j=performance.now()}),"loading"));if("loading"===o||"failed"===o)return o;let r=o[e];return r?(V.set(i,"loading"),L.loadAsync(`C:/Program Files/Git/aaa-native-resistance-game/creatures/${a?r.lod:r.file}`).then(e=>{e.scene.updateMatrixWorld(!0),e.scene.traverse(e=>{e instanceof t.mN&&(e.skeleton.update(),e.computeBoundingSphere(),e.boundingSphere.radius*=1.3,e.receiveShadow=!0)}),V.set(i,{scene:e.scene,clips:e.animations,meta:r})},()=>V.set(i,{failedAt:performance.now()})),"loading"):"failed"}let H=new t.cE(1,0,0),q=new t.cE(0,1,0),Y=new t.as,$=new t.as,Z=new t.cE,Q=e=>Math.min(1,Math.max(0,e));class X{root=new t.C9;tilt=new t.C9;body;mesh;material;mixer;actions=new Map;current;loco="idle";bones;seen=!0;tick=0;acc=0;lastDash=-1;recover=!1;frozen=!1;baseColor=new t.Es;meta;constructor(e){var a;let i,s,o;this.meta=e.meta,this.body=(a=e.scene,i=new Map,s=new Map,o=a.clone(),function e(t,a,i){i(t,a);for(let s=0;s<t.children.length;s++)e(t.children[s],a.children[s],i)}(a,o,function(e,t){i.set(t,e),s.set(e,t)}),o.traverse(function(e){if(!e.isSkinnedMesh)return;let t=i.get(e),a=t.skeleton.bones;e.skeleton=t.skeleton.clone(),e.bindMatrix.copy(t.bindMatrix),e.skeleton.bones=a.map(function(e){return s.get(e)}),e.bind(e.skeleton,e.bindMatrix)}),o),this.body.rotation.y=Math.PI,this.tilt.add(this.body),this.root.add(this.tilt),this.body.traverse(e=>{e instanceof t.mN&&(this.mesh=e,e.material=this.material=e.material.clone(),this.baseColor.copy(this.material.color),e.onBeforeRender=()=>{this.seen=!0})});let r=e.meta.bones,n=e=>e?this.body.getObjectByName(e):void 0;for(let a of(this.bones={head:n(r.head),neck:n(r.neck),jaw:n(r.jaw),spine:n(r.spine[r.spine.length-1])},this.mixer=new t.EV(this.body),e.clips))this.actions.set(a.name,this.mixer.clipAction(a));this.fade("idle")}hue=new t.Es;look(e,t,a,i=1){this.root.scale.setScalar(e),this.material?.color.copy(this.baseColor).multiplyScalar(void 0===a?t:i),void 0!==a&&this.material?.color.multiply(this.hue.setHex(a))}reset(){this.frozen=this.recover=!1,this.lastDash=-1,this.loco="idle",this.tilt.rotation.set(0,0,0),this.mixer.stopAllAction(),this.current=void 0,this.fade("idle")}fade(e,t=-1){let a=this.actions.get(e);if(a)return a!==this.current&&(a.reset().play(),t>=0&&(a.time=t),this.current&&this.current.crossFadeTo(a,.2,!1),this.current=a),a}pose(e,a,i){let s,o,r,n,l,c,h;if(this.mesh&&(this.mesh.castShadow=i),this.material){let e=.26*Q(a.hurt),t=a.wind01>=0&&a.dead01<0?a.heavy?.58:.3:0;this.material.emissive.setRGB(.92*e+t,.24*e+.68*t,.06*e)}if(this.tilt.rotation.x+=(a.pitch-this.tilt.rotation.x)*Q(8*e),this.tilt.rotation.z=a.dead01>=0&&!this.actions.has("death")?1.42*(s=B(a.dead01))*s*(3-2*s):this.tilt.rotation.z+(a.roll-this.tilt.rotation.z)*Q(8*e),this.root.position.y+=(o=a.dash01,r=a.leap,n=(this.meta.attack?.peak??0)*this.root.scale.y,o>=0?Math.sin(B(o)*Math.PI)*Math.max(0,r-n):0),this.frozen)return;let u=(l=a.dist,!this.seen||l>60?0:l>25?.5:1);if(this.seen=!1,this.acc+=e,this.tick++,a.dead01>=0){let e=this.fade("death");e&&(e.setLoop(t.ix,1),e.clampWhenFinished=!0,e.timeScale=1),this.mixer.update(this.acc),this.acc=0,(e?a.deadAge>=e.getClip().duration+.2:a.dead01>=1)&&(this.frozen=!0);return}if(0===u||u<1&&this.tick%2)return;let d=this.actions.get("attack"),f=this.meta.attack,m=a.dash01>=0||a.wind01>=0;if(this.lastDash>=0&&a.dash01<0&&(this.recover=!!d&&this.current===d),this.lastDash=a.dash01,d&&f&&m){var p,g,x;this.fade("attack"),d.timeScale=0,p=d.getClip().duration,g=a.wind01,x=a.dash01,d.time=f?(x>=0?f.crouch+(f.land-f.crouch)*B(x):f.crouch*B(g))*p:0,this.recover=!1}else if(this.recover&&d&&d.time<d.getClip().duration-.01&&a.stun<=0)d.timeScale=1,d.setLoop(t.ix,1),d.clampWhenFinished=!0;else{let e,i;this.recover=!1,this.loco=(e=this.loco,(i=a.speed)<.15?"idle":("run"===e?i>2.4:i>=2.8)?"run":"walk");let s=this.fade(this.loco);if(s){let e,i;s.setLoop(t.H8,1/0),s.timeScale="idle"===this.loco?1:(e=a.speed,(i=this.meta.stride[this.loco])>0?Math.min(1.6,Math.max(.6,e/i)):1.6)}}this.mixer.update(this.acc),this.acc=0;let{head:v,neck:w,jaw:y,spine:b}=this.bones,M=!d;if(y&&this.bend(y,H,(c=a.wind01,(h=a.dash01)>=0?.42*(1-B((h-.75)/.15)):c>=0?.3*B(c):0)),v&&M){let e=a.wind01>=0?.35*a.wind01:0,t=a.dash01>=0?-.6*Math.sin(Math.PI*Q((a.dash01-.55)/.45)):0;this.bend(v,H,e+t)}w&&a.stun>0&&this.bend(w,H,.4*Q(a.stun/.3)),b&&a.hurt>0&&this.bend(b,q,-.22*Q(a.hurt)*Math.sign(Math.sin(a.hitDir)||1))}bend(e,t,a){a&&e.parent&&(this.body.getWorldQuaternion(Y),e.parent.getWorldQuaternion($),Z.copy(t).applyQuaternion(Y).applyQuaternion($.invert()),e.quaternion.premultiply(Y.setFromAxisAngle(Z,a)))}dispose(){this.mixer.stopAllAction(),this.mixer.uncacheRoot(this.body),this.material?.dispose(),this.mesh?.skeleton.dispose(),this.root.removeFromParent()}}let K=["FoeBlade","FoeSpear","FoeAxe"],J=new t.cE(.01,-.36,-.07),ee=new t.as().setFromEuler(new t.FS(-2.03,.675,-3.2)),et=[{p:new t.cE(.01,-.36,-.07),q:new t.as().setFromEuler(new t.FS(-.557,-.051,.397))},{p:new t.cE(-.019,-.548,-.008),q:new t.as().setFromEuler(new t.FS(1.255,-.146,.02))},{p:new t.cE(.028,-.336,-.066),q:new t.as().setFromEuler(new t.FS(-1.413,.625,2.378))}],ea=(e,t,a,i)=>i?-1:"Ironclad"===e?2:"Marksman"===e?1:a||"Officer"===e?0:t%2,ei={p:new t.cE(.01,-.36,-.07),q:new t.as().setFromEuler(new t.FS(2.875,1.022,.12))},es={Crossbow:["HandR",[.01,-.36,-.07],[-.557,-.051,.397]],Arquebus:["HandR",[.01,-.36,-.07],[-.557,-.051,.397]],Montante:["HandR",[.01,-.36,-.07],[2,.08,0]],Rodela:["HandL",[-.051,-.19,-.155],[-.66,.55,.26]],Drum:["Torso",[-.42,.04,-.04],[-1.5708,0,0]],Quiver:["Torso",[.23,.03,.06],[-1.75,-.15,0]],Flask:["Torso",[-.2,0,-.11],[-1.62,.1,0]],Leash:["Torso",[.25,0,-.07],[-1.5708,-.12,0]],Pavise:["Torso",[0,.5,.27],[-1.62,0,0]]},eo=Object.fromEntries(Object.entries(es).map(([e,[,,a]])=>[e,new t.as().setFromEuler(new t.FS(...a))])),er=Object.fromEntries(Object.entries(es).map(([e,[,a]])=>[e,new t.cE(...a)])),en={Crossbow:[1.6,1.05,.6],Arquebus:[1.55,.8,.6],Drum:[-.55,-.15,.7]},el=["Crossbow","Arquebus","Montante","Drum"],ec=new t.nd,eh=new t.cE,eu=new t.as,ed=new t.cE,ef={champion:5938175,leader:0xffc94a,unique:0xd873ff};var em=e.i(63934);let ep={top:[Math.PI/2,-1,0,0,.18,.97],right:[-.3,1,0,.6,.15,Math.PI/2],left:[.3,-1,0,-.6,.15,Math.PI/2],low:[.06,1,0,.5,-.62,Math.PI/2],thrust:[.5,.3,0,0,.08,Math.PI/2]};e.i(199);var eg=e.i(4956),ex=e.i(51488);let ev=new t.o1(.08,.08,1,8,1,!0);ev.translate(0,.5,0);let ew=new Map;function ey(e){let a=ew.get(e);return a||(a=new t.p$({color:ex.k[e].beam,transparent:!0,blending:t.tq,depthWrite:!1}),ew.set(e,a)),a}let eb=e=>6+8*eg.g.indexOf(e)/(eg.g.length-1);var eM=e.i(53229);function ez(e){let a=[],i=[],s=[],o=[],r=(0,C.r)(2213),n=(e,t,o,r,n,l,c=l,h=l)=>{a.push(e,t,o),i.push(r,n),s.push(l,c,h)};if(e)for(let e=0;e<24;e++){let t=2.39996*e+.18*r(),i=e/23,s=1.25+3.85*i,l=6.2-3.1*i,c=(i>.78?2.25:i<.18?3.35:3.72)+1.05*r(),h=.68+.36*i,u=i<.22?1.16:1,d=i<.22?.92:1.06;for(let i=0;i<=9;i++){let r=i/9,f=r*c,m=7.9+s*r-l*r*r,p=.58+.54*r;for(let s=-1;s<=1;s++){let l=s*c*.215*(1-.18*r*r)+.14*Math.sin(4.8*r+e),g=a.length/3;n(1.25+Math.sin(t)*f+l*Math.cos(t),m+(-Math.abs(s)*(.36+.14*r)+.08*Math.sin(1.7*e)*s),Math.cos(t)*f-Math.sin(t)*l,(s+1)*.5,r,h*p*u,h*p*d,h*p*.86),i>0&&s>-1&&o.push(g-4,g-1,g-3,g-3,g-1,g)}}}else{for(let e=0;e<=24;e++){let t=e/24,i=.19*Math.pow(Math.max(0,1-6.5*t),2),s=(e%2==0?.014:-.008)*(1-.4*t),l=t>.9?(t-.9)*.48:0,c=.258-.104*t+i+s+l+.01*r(),h=.64+.34*Math.min(1,2.4*t)+(e%2==0?.05:-.04);for(let s=0;s<=11;s++){let r=s*C.N/11,l=i>.01?1+.16*Math.sin(5*r)*(i/.19):1,u=a.length/3,d=t>.9?.88*h:h,f=t>.9?1.04*h:.97*h,m=t>.9?.78*h:.92*h;n(1.25*t*t+c*l*Math.sin(r),8.25*t-.26,c*l*Math.cos(r),s/11,4.5*t,d,f,m),e>0&&s>0&&o.push(u-12-1,u-12,u-1,u-1,u-12,u)}}for(let e=0;e<5;e++){let t=e/5*C.N+.3,i=1.25+.22*Math.cos(t),s=7.62+e%2*.11,r=.22*Math.sin(t),l=a.length/3;for(let e=0;e<=5;e++){let t=(e/5-.5)*Math.PI;for(let a=0;a<=6;a++){let o=a/6*C.N;n(i+.12*Math.cos(t)*Math.cos(o),s+.14*Math.sin(t),r+.12*Math.cos(t)*Math.sin(o),a/6,e/5,.55,.58,.34)}}for(let e=0;e<5;e++)for(let t=0;t<6;t++){let a=l+7*e+t;o.push(a,a+1,a+6+1,a+1,a+6+2,a+6+1)}}}let l=new t.ld;return l.setAttribute("position",new t.ki(a,3)),l.setAttribute("uv",new t.ki(i,2)),l.setAttribute("color",new t.ki(s,3)),l.setIndex(o),l.computeVertexNormals(),l}function eS(e,a,i,s,o){if(!s.length)return Object.assign((e,t,a)=>{},{hide:e=>{}});let r=new t.YJ(a,i,s.length),n=new t.t,l=new t.Es;s.forEach(({x:e,y:t,z:a,scale:i,yaw:s,light:o},c)=>{n.position.set(e,t,a),n.rotation.y=s,n.scale.setScalar(i),n.updateMatrix(),r.setMatrixAt(c,n.matrix),r.setColorAt(c,l.setRGB(o*(.91+.12*Math.abs(Math.sin(s))),1.01*o,.92*o))}),r.castShadow=o,r.receiveShadow=!0,e.add(r);let c=r.instanceMatrix.array.slice(),h=r.instanceColor.array.slice(),u=new t.L0,d=a.boundingSphere??(a.computeBoundingSphere(),a.boundingSphere),f=new Float32Array(4*s.length),m=!1,p=1e9,g=1e9,x=1e9,v=0,w=0,y=0,b=-1,M=!0,z=new t.cE;return r.frustumCulled=!1,Object.assign((t,a,i)=>{if(!e.visible)return;m||(()=>{let t=e.matrixWorld;for(let e=0;e<s.length;e++){let a=s[e];u.center.set(a.x,a.y+d.center.y*a.scale,a.z).applyMatrix4(t),f[4*e]=u.center.x,f[4*e+1]=u.center.y,f[4*e+2]=u.center.z,f[4*e+3]=(d.radius+Math.abs(d.center.x))*a.scale+.3}m=!0})();let o=a.position;if(a.getWorldDirection(z),!M&&i===b){let e=o.x-p,t=o.y-g,a=o.z-x;if(e*e+t*t+a*a<.04&&z.x*v+z.y*w+z.z*y>.9995)return}p=o.x,g=o.y,x=o.z,v=z.x,w=z.y,y=z.z,b=i,M=!1;let n=r.instanceMatrix.array,l=r.instanceColor.array,S=0;for(let e=0;e<s.length;e++){let a=4*e,r=f[a],d=f[a+1],m=f[a+2],p=f[a+3],g=r-o.x,x=d-o.y,v=m-o.z,w=g*g+x*x+v*v,y=Math.min(i,s[e].reach??i);if(w>y*y||w>121&&(u.center.set(r,d,m),u.radius=p,!t.intersectsSphere(u)))continue;let b=16*e,M=16*S;for(let e=0;e<16;e++)n[M+e]=c[b+e];let z=3*e,k=3*S;l[k]=h[z],l[k+1]=h[z+1],l[k+2]=h[z+2],S++}r.count=S,r.instanceMatrix.clearUpdateRanges(),r.instanceMatrix.addUpdateRange(0,16*S),r.instanceColor.clearUpdateRanges(),r.instanceColor.addUpdateRange(0,3*S),r.visible=!!S,r.instanceMatrix.needsUpdate=r.instanceColor.needsUpdate=!0},{hide:e=>{e>=0&&(c.fill(0,16*e,16*e+3).fill(0,16*e+4,16*e+7).fill(0,16*e+8,16*e+11),M=!0)}})}let ek={hero:new t.$i(0,-999,0,0),cuts:Array.from({length:12},()=>new t.$i(0,0,-99,0))},eC=0,eD={uHero:{value:ek.hero},uCuts:{value:ek.cuts}},eP=`uniform vec4 uHero; uniform vec4 uCuts[12];
`,eE=(e,t,a)=>`
      if (uHero.w > 0.0) {
        vec3 wp = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        vec2 rel = wp.xz - uHero.xz;
        float dd = length(rel) + 0.001;
        float k = (1.0 - smoothstep(0.3, uHero.w, dd)) * (1.0 - smoothstep(1.2, 2.6, abs(wp.y - uHero.y - 0.6))) * (${e});
        mat3 im = mat3(instanceMatrix);
        // world push (x, down, z) into the instance's own space: the instance is a yaw and a uniform scale
        transformed += transpose(im) * vec3(rel / dd * k * 0.62, -k * 0.28).xzy / max(dot(im[0], im[0]), 0.0001);
      }
      ${a?`{
        vec2 root = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xz;
        float keep = 1.0;
        for (int c = 0; c < 12; c++) {
          vec4 u = uCuts[c];
          float age = ${t} - u.z;
          if (u.w > 0.0 && age >= 0.0 && age < 40.0 && distance(root, u.xy) < 1.0) keep = min(keep, max(1.0 - smoothstep(0.0, 0.12, age), smoothstep(30.0, 40.0, age)));
        }
        transformed *= keep;
      }`:""}
`;function e_(e,a,i,s=0,o){let r=new t.aV({map:e,side:t.Vs,alphaTest:.37,vertexColors:!0,roughness:.62,metalness:0,envMapIntensity:.65});return r.onBeforeCompile=e=>{e.uniforms.clock=a,e.uniforms.strength={value:i},s&&Object.assign(e.uniforms,eD),o&&(e.uniforms.plateNear=o),e.vertexShader="uniform float clock; uniform float strength;\n"+(s?eP:"")+e.vertexShader.replace("#include <begin_vertex>",`
      #include <begin_vertex>
      vec3 instPos = instanceMatrix[3].xyz;
      float gust = sin(clock * 0.85 + instPos.x * 0.09 + instPos.z * 0.07) * 0.65 + 0.35;
      float sway = clock * 1.48 + instPos.x * 0.8 + 1.15 * instPos.z + position.z * 1.05;
      float flutter = sin(clock * 5.2 + position.x * 6.4 + position.z * 5.1) * 0.22;
      float w = uv.y * uv.y * strength;
      transformed.x += (sin(sway) * (0.7 + 0.6 * gust) + flutter) * w;
      transformed.y += sin(sway * 1.42) * w * 0.58;
      transformed.z += cos(sway * 0.92) * w * 0.42;
    `+(s?eE("uv.y * uv.y","clock",s>1):"")),e.fragmentShader=(o?"uniform float plateNear;\n":"")+(0,eM.x)(e.fragmentShader,o?"plateNear":1.58).replace("#include <lights_fragment_end>",`
      #include <lights_fragment_end>
      // Warm tropical backlit leaf subsurface scattering (SSS)
      vec3 viewDir = normalize(vViewPosition);
      float sssRim = pow(1.0 - max(0.0, abs(dot(normalize(normal), viewDir))), 2.2);
      reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(1.18, 1.32, 0.48) * (0.12 + 0.28 * sssRim);
    `)},r.customProgramCacheKey=()=>`canopy-sss-${i.toFixed(2)}-${s}-${+!!o}`,r}let eT=new Map,eA=new R.GLTFLoader().setMeshoptDecoder(U.MeshoptDecoder);function eF(e){let a=new Float32Array(3*e.count);for(let t=0;t<e.count;t++)a[3*t]=e.getX(t),a[3*t+1]=e.getY(t),a[3*t+2]=e.getZ(t);return new t.f5(a,3)}let eI={patrol:[],hunt:[["Den",8,0,0,1,2.4]],grove:[["Cairn",0,0,0,1,1.1],["Conuco",4.1,.3,0,.62,0]],cache:[["Strongbox",0,0,.5,1.25,.7],["Supplies",2.7,.3,.1,1,1],["Stakes",5.6,.62,.5,1,.9,"x",1]],camp:[["fire",0,0,0,1,.7],["Tent",7.2,.05,0,1,1.3,"z",1.5],["Tent",7.2,.38,0,1,1.3,"z",1.5],["Tent",7.4,.71,0,1,1.3,"z",1.5],["Supplies",5.6,.22,.1,1,1],["ArmsRack",5.4,.55,0,1,.8],["Cage",8.6,.21,.1,1,1.2],["Banner",5.6,.88,.25,1,.3],["Stakes",10.2,.88,.5,1,.9,"x",1],["Stakes",10.2,.55,.5,1,.9,"x",1]],stronghold:[...Array.from({length:16},(e,t)=>0===t?["Gate",11,0,0,1,.4,"x",2.1]:5===t||11===t?null:["Palisade",11,t/16,0,1,1.05,"x",1.1]).filter(e=>!!e),["Watchtower",7.2,.5,0,1,2.1],["Tent",7.4,.27,.25,1,1.3,"z",1.5],["Tent",7.4,.73,.25,1,1.3,"z",1.5],["Falconet",8.4,.045,.5,1,.8],["ArmsRack",7.6,.14,0,1,.8],["Supplies",7.6,.86,.1,1,1],["Banner",9.2,.955,.25,1,.3],["Cage",5.6,.62,.1,1,1.2]],hamlet:[["fire",0,0,0,1,.7],["bohio",10,.1,0,1,3.04],["bohio",10.4,.43,0,1,3.04],["bohio",10,.76,0,1,3.04],["Conuco",11.6,.27,0,1,0],["FishRack",6.6,.6,0,1,.8,"x",.9],["pots",5.2,.92,.2,.83,.5],["Supplies",6.4,.26,.1,.8,.8]]};function eN(e){let t=(.37*e.n+.11*e.site+.07)%1;return eI[e.kind].map(([a,i,s,o,r,n,l,c=0])=>{let h=(t+s)*C.N,u=(0,C.S)(e,h,i),d=-h+o*C.N,f="x"===l?{x:Math.cos(d),z:-Math.sin(d)}:{x:Math.sin(d),z:Math.cos(d)},m=n?l?[-1,1].map(e=>({x:u.x+f.x*c*r*e,z:u.z+f.z*c*r*e,r:n*r})):[{...u,r:n*r}]:[];return{...u,name:a,yaw:d,size:r,bars:m}})}let eR=e=>e.r?[{x:e.x,z:e.z,r:e.r}]:eN(e).filter(e=>e.bars.length).map(e=>({x:e.x,z:e.z,r:5.5}));function eU(e,t,a,i,s=0,o=1){let r=t.clone();return r.position.set(a.x,i,a.z),r.rotation.y=s,r.scale.setScalar(o),e.add(r),r}function eB(e,a,i,s,o,r,n,l,c=3.6){let h=new t.kG(r,n,l),u=h.attributes.uv;for(let e=0;e<u.count;e++){let t=Math.floor(e/8);u.setXY(e,u.getX(e)*(0===t?l:r)/c,u.getY(e)*(1===t?l:n)/c)}let d=new t.kE(h,a);return d.position.set(i,s,o),d.receiveShadow=d.castShadow=!0,e.add(d),d}function eO(e=!1){let a=new t.Pg(1,2*!e),i=a.attributes.position;for(let e=0;e<i.count;e++){let t=i.getX(e),a=i.getY(e),s=i.getZ(e),o=.83+.31*(0,C.Q)(4*t+s,4*a+s);i.setXYZ(e,t*o,a*o*.77+.19,(.87*s+.13*a)*o)}a.computeVertexNormals();let s=a.attributes.uv;for(let e=0;e<s.count;e++)s.setXY(e,(i.getX(e)+.36*i.getZ(e))*.6,(i.getY(e)+.76*i.getZ(e))*.67);return a}function eL(e,a=new Set){let i=[],s=new Map;e.updateMatrixWorld(!0),e.traverse(e=>{if(!(e instanceof t.kE)||e instanceof t.YJ||e.children.length)return;let a=s.get(e.geometry)||{origin:e,all:[]};e.material===a.origin.material&&a.all.push(e),s.set(e.geometry,a)});let o=e.matrixWorld.clone().invert(),r=new Map,n=[];for(let[l,{origin:c,all:h}]of s){if(h.length<2)continue;let s=new t.YJ(l,c.material,h.length);s.castShadow=c.castShadow,s.receiveShadow=!0,h.forEach((e,i)=>{s.setMatrixAt(i,new t.nd().multiplyMatrices(o,e.matrixWorld));for(let s=e;s;s=s.parent)if(a.has(s)){let e=r.get(s)??[];r.set(s,e),e.push(e=>{let a=new t.nd().fromArray(u,16*i);e(a),a.toArray(u,16*i)})}e.removeFromParent()}),e.add(s),l.boundingSphere||l.computeBoundingSphere();let u=s.instanceMatrix.array.slice(),d=new t.nd,f=l.boundingSphere,m=h.map((e,t)=>f.clone().applyMatrix4(d.fromArray(u,16*t))),p=f.radius<1.6;s.frustumCulled=!1;let g=new Float32Array(4*m.length);for(let e=0;e<m.length;e++){let t=m[e];g[4*e]=t.center.x,g[4*e+1]=t.center.y,g[4*e+2]=t.center.z,g[4*e+3]=t.radius}let x=new t.L0,v=new t.cE,w=1e9,y=1e9,b=1e9,M=0,z=0,S=0,k=!1,C=!0;n.push(()=>{C=!0}),i.push((e,t,a)=>{let i=e.position;if(e.getWorldDirection(v),!C&&a===k){let e=i.x-w,t=i.y-y,a=i.z-b;if(e*e+t*t+a*a<.04&&v.x*M+v.y*z+v.z*S>.9995)return}w=i.x,y=i.y,b=i.z,M=v.x,z=v.y,S=v.z,k=a,C=!1;let o=p?a?21:50:a?61:115,r=o*o,n=s.instanceMatrix.array,l=0;for(let e=0;e<m.length;e++){let a=4*e,s=g[a],o=g[a+1],c=g[a+2],h=g[a+3],d=s-i.x,f=o-i.y,m=c-i.z,p=d*d+f*f+m*m;if(p>r||p>90&&(x.center.set(s,o,c),x.radius=h,!t.intersectsSphere(x)))continue;let v=16*e,w=16*l;for(let e=0;e<16;e++)n[w+e]=u[v+e];l++}s.count=l,s.visible=!!l,s.instanceMatrix.clearUpdateRanges(),s.instanceMatrix.addUpdateRange(0,16*l),s.instanceMatrix.needsUpdate=!0})}return Object.assign((e,t,a)=>i.forEach(i=>i(e,t,a)),{edit:(e,t)=>{r.get(e)?.forEach(e=>e(t)),n.forEach(e=>e())}})}var eV=e.i(78666),eW=e.i(26530);function ej(e,a,i){let s=e.clone();return s.wrapS=s.wrapT=t.FP,s.repeat.set(a,i),s.needsUpdate=!0,s}function eG(e){return{...function(e,a=0){return{CourtStone:new t.aV({map:ej(e["court-albedo"],2.1,2.1),normalMap:ej(e["court-normal"],2.1,2.1),normalScale:new t.wq(1.25,1.25),roughnessMap:ej(e["court-rough"],2.1,2.1),aoMap:ej(e["court-ao"],2.1,2.1),aoMapIntensity:.85,color:new t.Es(0xfff1dc).multiplyScalar(a||1),roughness:1,metalness:.02,envMapIntensity:.72}),CourtStoneDark:new t.aV({map:ej(e["court-albedo"],3.57,3.57),normalMap:ej(e["court-normal"],3.57,3.57),normalScale:new t.wq(1.5,1.5),roughnessMap:ej(e["court-rough"],3.57,3.57),aoMap:ej(e["court-ao"],3.57,3.57),aoMapIntensity:.9,color:new t.Es(0xfff1dc).multiplyScalar(.42),roughness:1,metalness:.02,envMapIntensity:.55})}}(e),CourtBronze:new t.Ox({color:9067054,metalness:.94,roughness:.38,normalMap:ej(e["detail-normal"],7,7),normalScale:new t.wq(.65,.65),clearcoat:.16,clearcoatRoughness:.42,envMapIntensity:1.25}),CourtGold:new t.Ox({color:0xffc873,metalness:1,roughness:.26,emissive:9327638,emissiveIntensity:.42,envMapIntensity:1.45}),CourtEmber:new t.aV({color:2231559,emissive:0xff5412,emissiveIntensity:2.2,roughness:.72,envMapIntensity:.5}),CourtFlame:new t.aV({color:0xffa654,emissive:0xff6a18,emissiveIntensity:2.25,roughness:.55,transparent:!0,opacity:.88,depthWrite:!1,side:t.Vs})}}function eH(e,a){e.updateMatrixWorld(!0);let i=eG(a),s=new Map;e.traverse(e=>{if(!(e instanceof t.kE))return;let a=e.material instanceof t.C2&&i[e.material.name]?e.material.name:"CourtStone",o=e.geometry.clone();for(let t of(o.applyMatrix4(e.matrixWorld),Object.keys(o.attributes)))"position"!==t&&"normal"!==t&&"uv"!==t&&o.deleteAttribute(t);o.getAttribute("normal")||o.computeVertexNormals();let r=!o.getAttribute("uv");r&&o.setAttribute("uv",new t.f5(new Float32Array(2*o.getAttribute("position").count),2)),o.morphAttributes={};let n=o.index?o.toNonIndexed():o;n!==o&&o.dispose(),r&&function(e){let t=e.getAttribute("position"),a=e.getAttribute("uv");for(let e=0;e<t.count;e+=3){let i=[0,1,2].map(a=>(Math.atan2(t.getX(e+a),t.getZ(e+a))/(2*Math.PI)+.5)*3),s=Math.max(...i);for(let o=0;o<3;o++)a.setXY(e+o,s-i[o]>1.5?i[o]+3:i[o],1.25*t.getY(e+o))}}(n),n.clearGroups();let l=s.get(a);l?l.push(n):s.set(a,[n])});let o=new t.C9;for(let[e,a]of s){let s=(0,eW.M)(a,!1);if(a.forEach(e=>e.dispose()),!s)continue;s.computeBoundingSphere();let r=new t.kE(s,i[e]);r.name=e,r.receiveShadow=!0,r.castShadow="CourtFlame"!==e&&"CourtEmber"!==e,("CourtFlame"===e||"CourtEmber"===e)&&(r.renderOrder=4),o.add(r)}return o}function eq(e,a,i,s=.05){let o=(0,C.v)(a),r=((0,C.v)({x:a.x+.6,z:a.z})-(0,C.v)({x:a.x-.6,z:a.z}))/1.2,n=((0,C.v)({x:a.x,z:a.z+.6})-(0,C.v)({x:a.x,z:a.z-.6}))/1.2,l=new t.cE(-r,1,-n).normalize();e.position.set(a.x,o+s,a.z),e.quaternion.setFromUnitVectors(new t.cE(0,1,0),l),e.rotateY(i)}var eY=t;class e$ extends eY.kE{constructor(e,t={}){super(e),this.isWater=!0;let i=this,s=void 0!==t.textureWidth?t.textureWidth:512,o=void 0!==t.textureHeight?t.textureHeight:512,r=void 0!==t.clipBias?t.clipBias:0,n=void 0!==t.alpha?t.alpha:1,l=void 0!==t.time?t.time:0,c=void 0!==t.waterNormals?t.waterNormals:null,h=void 0!==t.sunDirection?t.sunDirection:new eY.cE(.70707,.70707,0),u=new eY.Es(void 0!==t.sunColor?t.sunColor:0xffffff),d=new eY.Es(void 0!==t.waterColor?t.waterColor:8355711),f=void 0!==t.eye?t.eye:new eY.cE(0,0,0),m=void 0!==t.distortionScale?t.distortionScale:20,p=void 0!==t.side?t.side:eY.de,g=void 0!==t.fog&&t.fog,x=new eY._m,v=new eY.cE,w=new eY.cE,y=new eY.cE,b=new eY.nd,M=new eY.cE(0,0,-1),z=new eY.$i,S=new eY.cE,k=new eY.cE,C=new eY.$i,D=new eY.nd,P=new eY.zm,E=new eY.qL(s,o),_={name:"MirrorShader",uniforms:eY.SP.merge([a.O.fog,a.O.lights,{normalSampler:{value:null},mirrorSampler:{value:null},alpha:{value:1},time:{value:0},size:{value:1},distortionScale:{value:20},textureMatrix:{value:new eY.nd},sunColor:{value:new eY.Es(8355711)},sunDirection:{value:new eY.cE(.70707,.70707,0)},eye:{value:new eY.cE},waterColor:{value:new eY.Es(5592405)}}]),vertexShader:`
				uniform mat4 textureMatrix;
				uniform float time;

				varying vec4 mirrorCoord;
				varying vec4 worldPosition;

				#include <common>
				#include <fog_pars_vertex>
				#include <shadowmap_pars_vertex>
				#include <logdepthbuf_pars_vertex>

				void main() {
					mirrorCoord = modelMatrix * vec4( position, 1.0 );
					worldPosition = mirrorCoord.xyzw;
					mirrorCoord = textureMatrix * mirrorCoord;
					vec4 mvPosition =  modelViewMatrix * vec4( position, 1.0 );
					gl_Position = projectionMatrix * mvPosition;

				#include <beginnormal_vertex>
				#include <defaultnormal_vertex>
				#include <logdepthbuf_vertex>
				#include <fog_vertex>
				#include <shadowmap_vertex>
			}`,fragmentShader:`
				uniform sampler2D mirrorSampler;
				uniform float alpha;
				uniform float time;
				uniform float size;
				uniform float distortionScale;
				uniform sampler2D normalSampler;
				uniform vec3 sunColor;
				uniform vec3 sunDirection;
				uniform vec3 eye;
				uniform vec3 waterColor;

				varying vec4 mirrorCoord;
				varying vec4 worldPosition;

				vec4 getNoise( vec2 uv ) {
					vec2 uv0 = ( uv / 103.0 ) + vec2(time / 17.0, time / 29.0);
					vec2 uv1 = uv / 107.0-vec2( time / -19.0, time / 31.0 );
					vec2 uv2 = uv / vec2( 8907.0, 9803.0 ) + vec2( time / 101.0, time / 97.0 );
					vec2 uv3 = uv / vec2( 1091.0, 1027.0 ) - vec2( time / 109.0, time / -113.0 );
					vec4 noise = texture2D( normalSampler, uv0 ) +
						texture2D( normalSampler, uv1 ) +
						texture2D( normalSampler, uv2 ) +
						texture2D( normalSampler, uv3 );
					return noise * 0.5 - 1.0;
				}

				void sunLight( const vec3 surfaceNormal, const vec3 eyeDirection, float shiny, float spec, float diffuse, inout vec3 diffuseColor, inout vec3 specularColor ) {
					vec3 reflection = normalize( reflect( -sunDirection, surfaceNormal ) );
					float direction = max( 0.0, dot( eyeDirection, reflection ) );
					specularColor += pow( direction, shiny ) * sunColor * spec;
					diffuseColor += max( dot( sunDirection, surfaceNormal ), 0.0 ) * sunColor * diffuse;
				}

				#include <common>
				#include <packing>
				#include <bsdfs>
				#include <fog_pars_fragment>
				#include <logdepthbuf_pars_fragment>
				#include <lights_pars_begin>
				#include <shadowmap_pars_fragment>
				#include <shadowmask_pars_fragment>

				void main() {

					#include <logdepthbuf_fragment>
					vec4 noise = getNoise( worldPosition.xz * size );
					vec3 surfaceNormal = normalize( noise.xzy * vec3( 1.5, 1.0, 1.5 ) );

					vec3 diffuseLight = vec3(0.0);
					vec3 specularLight = vec3(0.0);

					vec3 worldToEye = eye-worldPosition.xyz;
					vec3 eyeDirection = normalize( worldToEye );
					sunLight( surfaceNormal, eyeDirection, 100.0, 2.0, 0.5, diffuseLight, specularLight );

					float distance = length(worldToEye);

					vec2 distortion = surfaceNormal.xz * ( 0.001 + 1.0 / distance ) * distortionScale;
					vec3 reflectionSample = vec3( texture2D( mirrorSampler, mirrorCoord.xy / mirrorCoord.w + distortion ) );

					float theta = max( dot( eyeDirection, surfaceNormal ), 0.0 );
					float rf0 = 0.3;
					float reflectance = rf0 + ( 1.0 - rf0 ) * pow( ( 1.0 - theta ), 5.0 );
					vec3 scatter = max( 0.0, dot( surfaceNormal, eyeDirection ) ) * waterColor;
					vec3 albedo = mix( ( sunColor * diffuseLight * 0.3 + scatter ) * getShadowMask(), ( vec3( 0.1 ) + reflectionSample * 0.9 + reflectionSample * specularLight ), reflectance);
					vec3 outgoingLight = albedo;
					gl_FragColor = vec4( outgoingLight, alpha );

					#include <tonemapping_fragment>
					#include <colorspace_fragment>
					#include <fog_fragment>	
				}`},T=new eY.Zg({name:_.name,uniforms:eY.SP.clone(_.uniforms),vertexShader:_.vertexShader,fragmentShader:_.fragmentShader,lights:!0,side:p,fog:g});T.uniforms.mirrorSampler.value=E.texture,T.uniforms.textureMatrix.value=D,T.uniforms.alpha.value=n,T.uniforms.time.value=l,T.uniforms.normalSampler.value=c,T.uniforms.sunColor.value=u,T.uniforms.waterColor.value=d,T.uniforms.sunDirection.value=h,T.uniforms.distortionScale.value=m,T.uniforms.eye.value=f,i.material=T,i.onBeforeRender=function(e,t,a){if(w.setFromMatrixPosition(i.matrixWorld),y.setFromMatrixPosition(a.matrixWorld),b.extractRotation(i.matrixWorld),v.set(0,0,1),v.applyMatrix4(b),S.subVectors(w,y),S.dot(v)>0)return;S.reflect(v).negate(),S.add(w),b.extractRotation(a.matrixWorld),M.set(0,0,-1),M.applyMatrix4(b),M.add(y),k.subVectors(w,M),k.reflect(v).negate(),k.add(w),P.position.copy(S),P.up.set(0,1,0),P.up.applyMatrix4(b),P.up.reflect(v),P.lookAt(k),P.far=a.far,P.updateMatrixWorld(),P.projectionMatrix.copy(a.projectionMatrix),D.set(.5,0,0,.5,0,.5,0,.5,0,0,.5,.5,0,0,0,1),D.multiply(P.projectionMatrix),D.multiply(P.matrixWorldInverse),x.setFromNormalAndCoplanarPoint(v,w),x.applyMatrix4(P.matrixWorldInverse),z.set(x.normal.x,x.normal.y,x.normal.z,x.constant);let s=P.projectionMatrix;C.x=(Math.sign(z.x)+s.elements[8])/s.elements[0],C.y=(Math.sign(z.y)+s.elements[9])/s.elements[5],C.z=-1,C.w=(1+s.elements[10])/s.elements[14],z.multiplyScalar(2/z.dot(C)),s.elements[2]=z.x,s.elements[6]=z.y,s.elements[10]=z.z+1-r,s.elements[14]=z.w,f.setFromMatrixPosition(a.matrixWorld);let o=e.getRenderTarget(),n=e.xr.enabled,l=e.shadowMap.autoUpdate;i.visible=!1,e.xr.enabled=!1,e.shadowMap.autoUpdate=!1,e.setRenderTarget(E),e.state.buffers.depth.setMask(!0),!1===e.autoClear&&e.clear(),e.render(t,P),i.visible=!0,e.xr.enabled=n,e.shadowMap.autoUpdate=l,e.setRenderTarget(o);let c=a.viewport;void 0!==c&&e.state.viewport(c)}}}let eZ=`
  uniform sampler2D uSky;
  uniform sampler2D morning;
  uniform sampler2D uCloud;
  uniform float clock;
  uniform vec4 skyLight;
  uniform vec3 tint;
  uniform float wind;
  varying vec3 dir;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  void main() {
    vec3 d = normalize(dir);
    vec3 sun = normalize(skyLight.xyz);
    float angle = atan(d.x, -d.z);
    float u = angle / 6.283185 + 0.185 + sin(clock * 0.01) * 0.004;
    float v = 0.5 + asin(clamp(d.y, -1.0, 1.0)) / 3.141593;
    float luminance = skyLight.w;
    float sunset = clamp(1.0 - skyLight.y * 1.65, 0.0, 1.0);
    float storm = clamp((wind - 1.0) * 0.42, 0.0, 1.0);
    float facing = max(0.0, dot(d, sun));

    // Base panoramic sky + physically-inspired Rayleigh zenith gradient
    vec3 skyTex = texture2D(uSky, vec2(u, v)).rgb;
    vec3 rayleighZenith = vec3(0.11, 0.34, 0.72);
    vec3 rayleighHorizon = vec3(0.58, 0.79, 0.92);
    vec3 rayleigh = mix(rayleighHorizon, rayleighZenith, pow(max(0.0, d.y), 0.55));
    vec3 noon = mix(skyTex * vec3(0.68, 0.96, 1.22), rayleigh, 0.36);

    float offset = atan(skyLight.x, -skyLight.z) / 6.283185;
    vec3 dawnTex = texture2D(morning, vec2(angle / 6.283185 + 0.5 - offset, 0.50 + 0.266 * asin(max(0.0, d.y)))).rgb;
    vec3 golden = mix(vec3(0.98, 0.54, 0.24), vec3(0.24, 0.34, 0.58), pow(max(0.0, d.y), 0.52));
    vec3 dawn = mix(dawnTex, golden, 0.28);
    vec3 sky = mix(noon, dawn, clamp(sunset * 1.48, 0.0, 1.0));

    // Volumetric multi-layer procedural cumulus & cirrus clouds
    if (d.y > 0.015) {
      float invY = 1.0 / (d.y + 0.16);
      vec2 windDrift = vec2(clock * 0.0042, clock * 0.0019) * (0.85 + wind * 0.35);
      vec2 cUV = d.xz * invY * 0.28 + windDrift;
      vec3 cn1 = texture2D(uCloud, cUV).rgb;
      vec3 cn2 = texture2D(uCloud, cUV * 2.35 - windDrift * 0.7).rgb;
      // Offset sample toward sun for cheap volumetric self-shadowing
      vec2 sunStep = sun.xz * 0.032;
      float cnSun = texture2D(uCloud, cUV + sunStep).r * 0.65 + texture2D(uCloud, cUV * 2.35 + sunStep * 1.4).g * 0.35;

      float cover = mix(0.46, 0.24, storm);
      float density = cn1.r * 0.62 + cn1.g * 0.28 + cn2.g * 0.22 - (1.0 - cn2.r) * 0.14;
      float cloudMask = smoothstep(cover, cover + 0.30, density);
      float horizonFade = smoothstep(0.018, 0.22, d.y);
      cloudMask *= horizonFade;

      float selfLight = clamp(1.0 - (cnSun - density + 0.12) * 2.6, 0.18, 1.0);
      float silverLining = pow(facing, 9.0) * (1.0 - cloudMask * 0.55) * 0.85;
      vec3 cloudLit = mix(vec3(1.05, 1.02, 0.97), vec3(1.18, 0.68, 0.40), sunset);
      vec3 cloudDark = mix(vec3(0.44, 0.56, 0.69), vec3(0.32, 0.26, 0.36), sunset);
      cloudDark = mix(cloudDark, vec3(0.18, 0.22, 0.27), storm);
      cloudLit = mix(cloudLit, vec3(0.42, 0.46, 0.52), storm * 0.82);
      vec3 cloudCol = mix(cloudDark, cloudLit, selfLight) + cloudLit * silverLining * (1.0 - storm * 0.7);

      // High wispy cirrus layer
      vec2 cirUV = d.xz * invY * 0.52 + vec2(clock * 0.0018, -clock * 0.0011);
      float cirrus = smoothstep(0.58, 0.86, texture2D(uCloud, cirUV).b * texture2D(uCloud, cirUV * vec2(2.6, 0.7)).r);
      sky = mix(sky, cloudLit * 0.95, cirrus * 0.26 * horizonFade * (1.0 - storm * 0.5));
      sky = mix(sky, cloudCol, cloudMask * mix(0.84, 0.94, storm));
    }

    // Storm darkening
    sky *= 1.0 - storm * 0.62;

    // Mie forward scattering atmospheric glow & HDR sun disc (triggers crisp subtle bloom)
    vec3 sunTint = mix(vec3(1.0, 0.92, 0.76), vec3(1.0, 0.58, 0.24), sunset);
    float mie = 0.09 * pow(facing, 6.0) + 0.14 * pow(facing, 28.0) + 0.28 * pow(facing, 110.0);
    float disc = 1.6 * pow(facing, 900.0) + 12.0 * pow(facing, 7200.0);
    sky += sunTint * (mie + disc * (1.0 - storm * 0.85)) * (1.0 - storm * 0.55);

    // Horizon aerial perspective haze
    float mist = pow(clamp(1.0 - d.y * 4.4, 0.0, 1.0), 2.35);
    vec3 horizonCol = mix(tint, tint * vec3(1.12, 0.92, 0.74), sunset * 0.65);
    sky = mix(sky, horizonCol, mist * 0.68);

    // Night sky: deep sapphire, subtle Milky Way band, twinkling stars, glowing moon
    vec3 night = mix(vec3(0.012, 0.032, 0.062), vec3(0.004, 0.011, 0.026), pow(max(0.0, d.y), 0.5));
    float mw = exp(-pow((d.x * 0.6 + d.y * 0.7 - 0.35) * 3.8, 2.0));
    night += vec3(0.04, 0.06, 0.11) * mw * texture2D(uCloud, vec2(u * 2.0, v * 2.0)).r;
    vec2 st = floor(vec2(u * 1800.0, v * 1050.0));
    float star = hash21(st);
    float twinkle = 0.68 + 0.32 * sin(clock * (2.2 + star * 5.0) + star * 100.0);
    float starVis = smoothstep(0.9968, 0.9999, star) * smoothstep(0.04, 0.42, d.y) * twinkle * (1.0 - storm);
    vec3 starCol = mix(vec3(0.82, 0.90, 1.0), vec3(1.0, 0.88, 0.72), fract(star * 17.3));
    night += starCol * starVis * 1.45;
    // Moon + lunar halo
    float moonHalo = 0.16 * pow(facing, 24.0) + 0.32 * pow(facing, 180.0);
    float moonDisc = smoothstep(0.99945, 0.99972, facing) * 2.8;
    night += vec3(0.62, 0.79, 1.0) * (moonHalo + moonDisc) * (1.0 - storm * 0.8);

    sky = mix(night, sky, luminance);
    gl_FragColor = vec4(sky, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`,eQ=`
  uniform sampler2D uSky;
  uniform sampler2D morning;
  uniform sampler2D uSea;
  uniform sampler2D uFoam;
  uniform sampler2D uCaustics;
  uniform sampler2D uCloud;
  uniform sampler2D uDepth;
  uniform sampler2D uMirror;
  uniform sampler2D uFlow;
  uniform mat4 uMirrorMatrix;
  uniform float uMirrorOn;
  uniform vec4 uKeels[4];
  uniform vec4 uTrail[TRAIL];
  uniform vec4 uRipple[8];
  uniform float clock;
  uniform vec4 skyLight;
  uniform vec3 tint;
  uniform float wind;
  varying vec3 vSurface;
  varying float vCrest;

  void main() {
    float t = clock;
    vec2 uv = vSurface.xz;
    vec3 eye = cameraPosition - vSurface;
    float distEye = length(eye);
    vec3 view = eye / max(0.0001, distEye);
    vec3 sun = normalize(skyLight.xyz);
    float sunset = clamp(1.0 - skyLight.y * 1.65, 0.0, 1.0);
    float storm = clamp((wind - 1.0) * 0.42, 0.0, 1.0);

    // Multi-octave animated wave normal sampling with distance fade (eliminates far shimmer)
    float detailFade = 1.0 - smoothstep(45.0, 340.0, distEye);
    float microFade = 1.0 - smoothstep(12.0, 95.0, distEye);
    vec3 a = texture2D(uSea, uv * vec2(0.024, 0.051) + vec2(-0.014, 0.013) * t, -0.8).rgb;
    vec3 b = texture2D(uSea, uv.yx * vec2(0.074, 0.122) - vec2(0.026, 0.024) * t, -0.5).rgb;
    vec3 c = texture2D(uSea, uv * vec2(0.0061, 0.0118) + vec2(0.003, 0.006) * t, -0.7).rgb;
    vec3 m = texture2D(uSea, uv * vec2(0.24, 0.29) + vec2(0.06, -0.05) * t).rgb;

    // Analytical swell gradient (matches vertex shader & Simulation.surface())
    float long1 = cos(uv.x * 0.071 + uv.y * 0.021 + t * 0.92);
    float long2 = -sin(uv.y * 0.097 - uv.x * 0.016 + t * 1.17);
    float long3 = cos(uv.x * 0.032 - uv.y * 0.042 + t * 0.71);
    float chop1 = cos(uv.x * 0.21 - uv.y * 0.16 + t * 1.85);
    float chop2 = -sin(uv.x * 0.15 + uv.y * 0.24 - t * 2.12);
    vec2 swell = wind * (
      vec2(0.071, 0.021) * 0.168 * long1 +
      vec2(-0.016, 0.097) * 0.106 * long2 +
      vec2(0.032, -0.042) * 0.105 * long3 +
      (vec2(0.21, -0.16) * 0.028 * chop1 + vec2(0.15, 0.24) * 0.022 * chop2) * detailFade
    );
    vec2 ripple = (a.rg + b.gr * detailFade + c.rg - (1.0 + 0.5 * detailFade)) * vec2(0.34, 0.54);
    ripple += (m.rg - 0.5) * 0.18 * microFade * (0.7 + 0.4 * wind);
    vec2 slope = ripple - 3.6 * swell;
    vec3 normal = normalize(vec3(slope.x, 1.0, slope.y));

    // Underwater view looking up: Snell's window + shimmering caustic web
    if (!gl_FrontFacing) {
      float ang = clamp(dot(normal, -view), 0.0, 1.0);
      float window = smoothstep(0.55, 0.86, ang + (c.g - 0.5) * 0.16);
      vec3 caust = texture2D(uCaustics, uv * 0.12 + vec2(t * 0.04, -t * 0.03) + slope * 0.08).rgb;
      float gleam = pow(max(0.0, dot(normal, sun)), 14.0);
      vec3 interior = mix(vec3(0.014, 0.19, 0.24), vec3(0.38, 0.78, 0.76), window) * (0.65 + 0.35 * c.b);
      interior += vec3(0.45, 0.86, 0.80) * (0.14 + 0.28 * window) * caust.r;
      interior += vec3(0.65, 0.92, 0.88) * gleam * 0.45;
      interior = mix(interior, vec3(0.008, 0.072, 0.105), 1.0 - exp(-distEye * 0.064));
      gl_FragColor = vec4(interior * (0.30 + 0.70 * skyLight.w), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      return;
    }

    // Refracted water depth lookup
    float d = (texture2D(uDepth, (uv + vec2(1400.5) + slope * 0.48) / 2800.0).r - 0.8) * -10.0;
    float wobble = a.b + b.b - 1.0;

    // Beer-Lambert optical absorption (crystal coral shallows -> turquoise -> deep sapphire)
    vec3 absorb = exp(-max(0.0, d) * vec3(0.46, 0.14, 0.09));
    vec3 sandBed = vec3(0.68, 0.64, 0.49);
    vec3 shallow = vec3(0.035, 0.56, 0.52);
    vec3 midSea  = vec3(0.006, 0.21, 0.30);
    vec3 abyss   = vec3(0.003, 0.062, 0.125);
    vec3 waterBody = mix(shallow, midSea, smoothstep(0.9, 4.8, d + c.b * 0.9));
    waterBody = mix(waterBody, abyss, smoothstep(3.8, 9.2, d));
    // Blend visible refracted sandy seabed in crystal shallows
    vec3 color = mix(waterBody, sandBed * absorb * 1.15, clamp(exp(-max(0.0, d) * 0.62), 0.0, 0.78));

    // Dual-layer animated Voronoi caustics projected onto shallow seabed
    float caustVis = clamp(1.0 - d * 0.24, 0.0, 1.0) * (1.0 - smoothstep(30.0, 120.0, distEye));
    if (caustVis > 0.005) {
      vec2 cUV1 = uv * 0.16 + vec2(t * 0.038, -t * 0.029) + slope * 0.11;
      vec2 cUV2 = uv * 0.23 - vec2(t * 0.031, t * 0.044) - slope * 0.09;
      float ca1 = texture2D(uCaustics, cUV1).r;
      float ca2 = texture2D(uCaustics, cUV2).g;
      // Subtle chromatic dispersion
      vec3 caRGB = vec3(
        texture2D(uCaustics, cUV1 + vec2(0.004, 0.0)).r,
        ca1,
        texture2D(uCaustics, cUV1 - vec2(0.004, 0.0)).r
      ) * 0.65 + ca2 * 0.55;
      color += caRGB * vec3(0.36, 0.78, 0.72) * caustVis * 0.42 * (0.4 + 0.6 * skyLight.w);
    }

    // Subsurface scattering (SSS): luminous emerald-jade glow through backlit wave crests!
    float backLit = pow(clamp(dot(view, -sun + normal * 0.38), 0.0, 1.0), 3.2);
    float crestHeight = clamp(vCrest * 1.45 + 0.22, 0.0, 1.0);
    float sss = (backLit * 0.75 + 0.18 * pow(max(0.0, 1.0 - normal.y), 1.5)) * crestHeight;
    vec3 sssCol = mix(vec3(0.04, 0.72, 0.58), vec3(0.18, 0.62, 0.42), sunset * 0.5);
    color += sssCol * sss * (0.55 + 0.45 * clamp(1.0 - d * 0.06, 0.0, 1.0)) * (1.0 - storm * 0.55);

    // Drifting cloud shadows across the ocean surface
    vec2 csUV = uv * 0.0018 + vec2(t * 0.0042, t * 0.0019);
    float cloudShadow = smoothstep(0.46, 0.76, texture2D(uCloud, csUV).r);
    color *= 1.0 - cloudShadow * 0.22 * skyLight.w;

    // Schlick Fresnel (F0 = 0.02 for water)
    float ndv = max(0.0, dot(normal, view));
    float fresnel = 0.02 + 0.98 * pow(1.0 - ndv, 4.6);

    // Sky & horizon reflection
    vec3 refl = reflect(-view, normal);
    refl.y = max(0.015, refl.y);
    vec2 rSkyUV = vec2(atan(refl.x, -refl.z) / 6.283185 + 0.185, 0.5 + asin(clamp(refl.y, 0.0, 1.0)) / 3.141593);
    vec3 reflected = texture2D(uSky, rSkyUV).rgb * vec3(0.76, 0.96, 1.15);
    vec2 sunRefUV = vec2(atan(refl.x, -refl.z) / 6.283185 + 0.5 - atan(sun.x, -sun.z) / 6.283185, rSkyUV.y);
    reflected = mix(reflected, texture2D(morning, sunRefUV).rgb, clamp(sunset * 1.45, 0.0, 1.0));
    // Add reflected clouds softly
    float rCloud = smoothstep(0.48, 0.78, texture2D(uCloud, refl.xz / (refl.y + 0.2) * 0.28 + vec2(t * 0.0042, t * 0.0019)).r);
    reflected = mix(reflected, mix(vec3(0.95, 0.96, 0.98), vec3(1.0, 0.68, 0.42), sunset), rCloud * 0.42 * (1.0 - storm * 0.5));
    float gloss = 0.0;
    if (uMirrorOn > 0.0) {
      // The mirrored world (hulls, islands, the same sky), bent into silky bands by long flowing ripples: four drifting layers
      // of one normal map, laid the way three's Water lays them. Open water takes more of it than the clear shallows.
      vec2 fuv = vSurface.xz;
      vec2 flow = (texture2D(uFlow, fuv / 103.0 + vec2(clock / 17.0, clock / 29.0)).rg + texture2D(uFlow, fuv / 107.0 - vec2(clock / -19.0, clock / 31.0)).rg
        + texture2D(uFlow, fuv / vec2(8907.0, 9803.0) + vec2(clock / 101.0, clock / 97.0)).rg + texture2D(uFlow, fuv / vec2(1091.0, 1027.0) - vec2(clock / 109.0, clock / -113.0)).rg) * 0.5 - 1.0;
      vec4 mc = uMirrorMatrix * vec4(vSurface.x, 0.0, vSurface.z, 1.0);
      // The mirror already holds the night and the storm as drawn; the sea's own night and storm grade at the end would
      // darken it twice, so it is lifted here by exactly that grade. A touch of the water's blue keeps noon from going milky.
      reflected = texture2D(uMirror, mc.xy / mc.w + (flow * 3.0 + slope * 0.8) * (0.001 + 1.0 / distEye)).rgb * vec3(0.86, 0.97, 1.06)
        / (mix(vec3(0.045, 0.14, 0.22), vec3(1.0), skyLight.w) * (1.0 - storm * 0.26));
      // the same ripples tilt how much sky each patch of water returns, so the sheen runs in bands
      fresnel = 0.02 + 0.98 * pow(1.0 - max(0.0, dot(normalize(normal + vec3(flow.x, 0.0, flow.y) * 1.2), view)), 4.6);
      gloss = 0.26 * smoothstep(0.6, 4.5, d);
    }
    color = mix(color, reflected, clamp(0.06 + gloss + 0.72 * fresnel, 0.0, 0.9));

    // GGX-inspired sun specular + sparkling micro-glint path (HDR for bloom)
    vec3 halfV = normalize(sun + view);
    float ndh = max(0.0, dot(normal, halfV));
    float rough = mix(0.045, 0.14, clamp(distEye / 320.0, 0.0, 1.0));
    float a2 = rough * rough;
    float denom = ndh * ndh * (a2 - 1.0) + 1.0;
    float ggx = a2 / max(0.0001, 3.14159 * denom * denom);
    float rSun = max(0.0, dot(refl, sun));
    float glint = pow(rSun, 360.0) * 1.8 + pow(rSun, 1400.0) * 5.2 + ggx * 0.055;
    vec3 specCol = mix(vec3(1.0, 0.92, 0.76), vec3(1.0, 0.64, 0.30), sunset);
    color += specCol * (glint + 0.16 * pow(rSun, 18.0)) * (1.0 - storm * 0.75) * (1.0 - cloudShadow * 0.55);

    // Lacy cellular shoreline surf & rolling breaking foam (using foam.jpg)
    vec3 foamTex1 = texture2D(uFoam, uv * 0.19 + vec2(t * 0.03, -t * 0.02) + slope * 0.06).rgb;
    vec3 foamTex2 = texture2D(uFoam, uv * 0.43 - vec2(t * 0.04, t * 0.03)).rgb;
    float lace = foamTex1.r * 0.62 + foamTex2.r * 0.38;
    float surf = d + wobble * 0.19 + (c.b - 0.5) * 0.24;
    float swash = sin(surf * 8.6 + t * 2.15 + 0.72 * sin(uv.x * 0.48 + uv.y * 0.37));
    float shoreLine = (1.0 - smoothstep(-0.08, 0.38, surf + 0.10 * swash)) * (0.65 + 0.45 * lace);
    float surfBand = (1.0 - smoothstep(0.0, 2.15, surf)) * smoothstep(0.42, 1.05, swash + lace * 1.15 - 0.35);
    // Secondary retreating lacy sheet
    float sheet = (1.0 - smoothstep(0.0, 1.35, surf)) * smoothstep(0.56, 0.88, lace) * 0.55;
    // Open-ocean whitecaps on steep wave crests driven by wind
    float whitecap = smoothstep(0.28, 0.82, vCrest + (c.b - 0.45) * 0.45) * smoothstep(0.38, 0.82, lace) * clamp((wind - 0.85) * 0.55, 0.0, 1.0);
    float foam = clamp(shoreLine + surfBand * 0.82 + sheet + whitecap, 0.0, 1.0);
    vec3 foamCol = mix(vec3(0.92, 0.98, 0.97), vec3(1.0, 0.86, 0.72), sunset * 0.42);
    color = mix(color, foamCol, foam * 0.92);

    // Hull shadow occlusion + aerated Kelvin V-wake behind vessels
    for (int i = 0; i < 4; i++) {
      vec4 boat = uKeels[i];
      if (boat.w == 0.0 && boat.x > 3000.0) continue;
      vec2 rel = uv - boat.xy;
      if (dot(rel, rel) > 3900.0) continue;
      float cs = cos(boat.z), sn = sin(boat.z);
      vec2 along = vec2(rel.x * cs - rel.y * sn, rel.x * sn + rel.y * cs);
      float hull = length(along / vec2(4.4, 10.6));
      float wakeNoise = texture2D(uFoam, along * vec2(0.14, 0.09) + vec2(0.0, t * 0.36)).r;
      float shadow = length((along + vec2(cs * 3.0, sn * -3.0)) / vec2(6.4, 13.0));
      color = mix(color, vec3(0.004, 0.042, 0.062), 0.78 * (1.0 - smoothstep(0.45, 1.55, shadow + wobble * 0.4)));
      float churn = 1.0 - smoothstep(0.04, 0.42, abs(hull - 0.94 + wobble * 0.18));
      float sail = clamp(abs(boat.w) * 0.13, 0.0, 1.0);
      // Kelvin V-arms (~19.5 deg half-angle)
      float spread = abs(along.x) - max(0.0, along.y + 7.5) * 0.31 - 1.75;
      float vArm = 1.0 - smoothstep(0.04, 1.55 + max(0.0, along.y) * 0.055, abs(spread + (wakeNoise - 0.5) * 2.2));
      float sternWash = (1.0 - smoothstep(0.0, 2.2, abs(along.x))) * smoothstep(-4.0, 2.0, along.y) * (1.0 - smoothstep(2.0, 22.0, along.y));
      float froth = smoothstep(-9.0, 2.0, along.y) * (1.0 - smoothstep(8.0, 42.0, along.y));
      float bubbles = churn * (0.10 + 0.90 * sail) + (vArm * 0.85 + sternWash * 0.65) * sail * froth;
      color = mix(color, foamCol, clamp(bubbles * (wakeNoise * 1.85 + 0.15), 0.0, 0.92));
    }

    WAKE_SLOT
    // Distance atmospheric haze & night grading
    float haze = 1.0 - exp(-distEye * distEye * 0.0000046);
    vec3 hazeCol = mix(tint, tint * vec3(1.10, 0.92, 0.76), sunset * 0.55);
    color = mix(color, hazeCol, haze * 0.80);
    vec3 nightWater = color * vec3(0.045, 0.14, 0.22) + vec3(0.35, 0.58, 0.88) * glint * 0.08;
    color = mix(nightWater, color, skyLight.w);
    color *= 1.0 - storm * 0.26;

    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`,eX=null;function eK(e,a,i){let{heights:s,rx:o,rz:r,w:n}=(0,C.W)(e),l=Math.ceil(2*o/a),c=Math.ceil(2*r/a),h=new t.CQ(2*o,2*r,l,c).rotateX(-Math.PI/2),u=h.getAttribute("position"),d=new Float32Array(4*u.count);for(let t=0;t<u.count;t++){let a=Math.round(u.getX(t)),i=Math.round(u.getZ(t)),l=(i+r)*n+a+o,c=s[l];u.setXYZ(t,a,c,i);let h=(0,C.Q)(.34*a+e.id,.34*i),f=(0,C.Q)(.053*a,.056*i),m=(0,C.e)(e,a,i),p=(0,C.k)(.68,2.65,c+.52*h)*(.042+.958*(0,C.k)(1.21,3.48,m+1.32*h-.6)),g=2/Math.sqrt(4+(s[l+1]-s[l-1])**2+(s[l+n]-s[l-n])**2),x=((0,C.k)(.89,.59,(g||1)-.102*h)+.17*(0,C.k)(4,20,c))*(0,C.k)(.34,3.4,m),v=(0,C.O)(1-.28*(s[l-1]+s[l+1]+s[l-n]+s[l+n]-4*c||0),.56,1.05);d[4*t]=p,d[4*t+1]=x,d[4*t+2]=(.69+.28*f+.098*h)*v,d[4*t+3]=6===e.id?.97*(0,C.k)(3,36,c):0}h.setAttribute("ecology",new t.f5(d,4)),h.computeVertexNormals();let f=h.index.array,m=[];for(let e=0;e<f.length;e+=3)(u.getY(f[e])>-13.8||u.getY(f[e+1])>-13.8||u.getY(f[e+2])>-13.8)&&m.push(f[e],f[e+1],f[e+2]);h.setIndex(m);let p=new t.kE(h,i);if(p.position.set(e.x,0,e.z),p.receiveShadow=!0,m.length>36e3){let a=new Map;for(let i=0;i<m.length;i+=3){let s=m[i],o=100*Math.floor(u.getX(s)/28)+Math.floor(u.getZ(s)/28),r=a.get(o);r||(r={bounds:new t.VQ,idx:[]},a.set(o,r));for(let t=0;t<3;t++){let a=m[i+t];r.idx.push(a);let s=u.getX(a)+e.x,o=u.getY(a),n=u.getZ(a)+e.z,{min:l,max:c}=r.bounds;l.x=Math.min(s,l.x),l.y=Math.min(o,l.y),l.z=Math.min(n,l.z),c.x=Math.max(s,c.x),c.y=Math.max(o,c.y),c.z=Math.max(n,c.z)}}let i=Array.from(a.values()),s=new t.eW,o=new t.nd,r=new t.cE,n=0,l=0,c=1e9,d=1e9,f=1e9,g=0,x=0,v=0;p.userData.clip=e=>{let t=e.position;e.getWorldDirection(r);let a=t.x-c,u=t.y-d,m=t.z-f;if(a*a+u*u+m*m<.09&&r.x*g+r.y*x+r.z*v>.999)return;c=t.x,d=t.y,f=t.z,g=r.x,x=r.y,v=r.z,s.setFromProjectionMatrix(o.multiplyMatrices(e.projectionMatrix,e.matrixWorldInverse));let p=-0x7ee3623b,w=0;for(let e=0;e<i.length;e++)s.intersectsBox(i[e].bounds)&&(p=Math.imul(p^e+1,0x1000193),w=w+1|0);if(p===n&&w===l)return;n=p,l=w;let y=0,b=h.index,M=b.array;for(let e=0;e<i.length;e++)s.intersectsBox(i[e].bounds)&&(M.set(i[e].idx,y),y+=i[e].idx.length);h.setDrawRange(0,y),b.clearUpdateRanges(),b.addUpdateRange(0,y),b.needsUpdate=!0}}return p}let eJ={uniforms:{tDiffuse:{value:null}},vertexShader:`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,fragmentShader:`
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    float clean(float x) {
      if ((floatBitsToInt(x) & 0x7fffffff) > 0x7f800000) return 0.0;
      return clamp(x, 0.0, 1024.0);
    }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      gl_FragColor = vec4(clean(c.r), clean(c.g), clean(c.b), clean(c.a));
    }`},e0={uniforms:{tDiffuse:{value:null},uSunScreen:{value:new t.wq(.5,.7)},uSunStrength:{value:0},uSunColor:{value:new t.Es(0xffdfa8)},uUnderwater:{value:0},uImpact:{value:0},uTime:{value:0},uVignette:{value:.24}},vertexShader:`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,fragmentShader:`
    uniform sampler2D tDiffuse;
    uniform vec2 uSunScreen;
    uniform float uSunStrength;
    uniform vec3 uSunColor;
    uniform float uUnderwater;
    uniform float uImpact;
    uniform float uTime;
    uniform float uVignette;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec2 uv = vUv;
      // Subtle underwater refractive shimmer
      if (uUnderwater > 0.001) {
        uv.x += sin(uv.y * 22.0 + uTime * 2.4) * 0.0028 * uUnderwater;
        uv.y += cos(uv.x * 19.0 + uTime * 2.0) * 0.0022 * uUnderwater;
      }

      // Dynamic impact / parry radial chromatic aberration
      vec2 centered = uv - 0.5;
      float r2 = dot(centered, centered);
      float ca = (uImpact * 0.0085 + uUnderwater * 0.0022) * (0.35 + r2 * 2.2);
      vec3 col;
      if (ca > 0.0001) {
        col.r = texture2D(tDiffuse, uv + centered * ca).r;
        col.g = texture2D(tDiffuse, uv).g;
        col.b = texture2D(tDiffuse, uv - centered * ca).b;
      } else {
        col = texture2D(tDiffuse, uv).rgb;
      }

      // Subtle crepuscular sun-shafts (8-tap radial scattering toward projected sun)
      if (uSunStrength > 0.005) {
        vec2 delta = (uSunScreen - uv) * 0.065;
        vec2 sUv = uv;
        float rays = 0.0;
        float decay = 1.0;
        for (int i = 0; i < 8; i++) {
          sUv += delta;
          vec2 clamped = clamp(sUv, vec2(0.0), vec2(1.0));
          vec3 sp = texture2D(tDiffuse, clamped).rgb;
          float lum = max(0.0, dot(sp, vec3(0.2126, 0.7152, 0.0722)) - 0.78);
          rays += lum * decay;
          decay *= 0.84;
        }
        float sunProx = 1.0 - smoothstep(0.0, 1.15, length(uv - uSunScreen));
        col += uSunColor * rays * uSunStrength * sunProx * 0.085;
      }

      // Underwater cyan-teal absorption & shimmering top light rays
      if (uUnderwater > 0.001) {
        float shaft = pow(0.5 + 0.5 * sin(uv.x * 14.0 + uTime * 0.9 + sin(uv.x * 5.0 - uTime * 0.5)), 4.0) * uv.y;
        col = mix(col, col * vec3(0.68, 0.96, 1.06) + vec3(0.03, 0.14, 0.16) * shaft, uUnderwater * 0.55);
      }

      // Subtle warm-highlight / cool-shadow filmic split-toning & micro-contrast
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(0.96, 0.99, 1.05);
      vec3 hiTint = vec3(1.04, 1.01, 0.96);
      col *= mix(shadowTint, hiTint, smoothstep(0.08, 0.82, luma));
      col = mix(vec3(luma), col, 1.06); // gentle natural saturation lift

      // Soft optical vignette
      float vig = 1.0 - smoothstep(0.42, 1.08, length(centered) * 1.38) * uVignette;
      col *= vig;

      // Very fine film grain to eliminate 8-bit sky banding
      float g = (hash(uv * vec2(1920.0, 1080.0) + fract(uTime) * 137.0) - 0.5) * 0.009;
      col += g;

      gl_FragColor = vec4(max(vec3(0.0), col), 1.0);
    }`},e1=new Set;e.s(["Engine",0,class e{canvas;gl;composer=null;bloomPass=null;fxaaPass=null;composerSamples=-1;atmoPass=null;pmrem;envRig=(function(){let e=new t.P6,a={uTop:{value:new t.Es(2979012)},uHorizon:{value:new t.Es(0xdbeaf2)},uGround:{value:new t.Es(2778728)},uSunDir:{value:new t.cE(.4,.5,-.7).normalize()},uSunCol:{value:new t.Es(0xffe0b0)},uSunPow:{value:4.5}},i=new t.kE(new t.Gu(20,24,16),new t.Zg({side:t.tw,uniforms:a,vertexShader:"varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",fragmentShader:`
        uniform vec3 uTop, uHorizon, uGround, uSunDir, uSunCol;
        uniform float uSunPow;
        varying vec3 vD;
        void main() {
          vec3 d = normalize(vD);
          vec3 sky = d.y >= 0.0
            ? mix(uHorizon, uTop, pow(d.y, 0.55))
            : mix(uHorizon * 0.65, uGround, pow(-d.y, 0.45));
          float s = max(0.0, dot(d, uSunDir));
          sky += uSunCol * (pow(s, 14.0) * 0.45 + pow(s, 180.0) * uSunPow);
          gl_FragColor = vec4(sky, 1.0);
        }`}));return e.add(i),{envScene:e,uniforms:a}})();envRT=null;lastEnvKey="";scene=new t.P6;sea=new t.P6;eye=new t.zm(55,1,.046,1300);sun=new t.ya(0xffd696,2.85);rim=new t.ya(9426671,.65);ambient=new t.VF(0xfff6ef,4945008,1.25);fire=new t.SN(0xff7228,7.2,14,1.55);clock={value:0};sunDir={value:new t.$i(.42,.35,-.71,1)};tint={value:new t.Es(0xc9dccd)};wind={value:1};channels;ecology;reef;terrain;cast;cave=null;courtFx=null;effects;beams;biomes=new Map;data;callback;low;adaptive=1;w=0;h=0;quality="";anchor=new t.cE;lookAhead=new t.cE;camRoll=0;camTrauma=0;locked=!1;ray=new t.cE;id=0;previous=0;ticks=0;windowAt=0;fps=0;lastUI=-1;destroyed=!1;cancel=new AbortController;t=0;lastLight=-8;lightOrigin=new t.cE;idle=!0;underwaterBlend=0;impactBlend=0;_cw=0;_ch=0;_ro=null;_tmpCol=new t.Es;_tmpV1=new t.cE;_tmpV2=new t.cE;_wakeBoats=[];_autoPause=!0;_lastFrameMs=0;sim;static async make(t,i,s,o,r,n){let l=document.createElement("canvas").getContext("webgl2"),c=l?.getExtension("WEBGL_debug_renderer_info"),h=!!c&&/swiftshader|llvmpipe|software/i.test(l.getParameter(c.UNMASKED_RENDERER_WEBGL)),u=h||navigator.hardwareConcurrency<=2||matchMedia("(max-width:720px), (pointer:coarse)").matches;l?.getExtension("WEBGL_lose_context")?.loseContext();let d=new a.T({canvas:t,antialias:u&&!h&&"Performance"!==i.settings.quality,powerPreference:"high-performance",alpha:!1,preserveDrawingBuffer:n?.preserveDrawingBuffer??!1});s.progress(.04);try{let a=await (0,y.loadAssets)(e=>{o.aborted||s.progress(.055+.68*e)},u);if(o.aborted)return void d.dispose();await new Promise(e=>requestAnimationFrame(()=>e()));let l=new e(d,t,a,i,s,u,r,n?.autoPause??!0);if(o.aborted)return void l.dispose();return s.progress(1),l}catch(e){throw d.dispose(),e}}constructor(e,i,s,o,r,n,l,c=!0){var h,u;let d,f,m,p,g,x,v,w,M,R,U,B,L,V,W,j,H,q,Y,$,Z,Q,eg,ex,ew,eM,ez,eS,eD,eP,eE,e_,eT,eA,eF,eI,eN,eR,eU,eB,eO,eL,eV,ej,eG,eH,eq,eY,eJ,e0,e1,e2,e3,e5,e4,e8,e6,e9,e7,te,tt,ta,ti,ts,to,tr,tn,tl,tc,th,tu,td,tf,tm,tp,tg,tx,tv,tw,ty,tb,tM,tz;if(this._autoPause=c,this.canvas=i,this.data=s,this.callback=r,this.gl=e,this.low=n,n)for(let e of Object.values(s.textures))e.anisotropy=1;this.gl.outputColorSpace=t.nj,this.gl.toneMapping=t.c2,this.gl.toneMappingExposure=1.04,this.pmrem=new a.c(this.gl),this.pmrem.compileEquirectangularShader(),this.scene.background=new t.Es(0x98c7cd),this.scene.fog=new t.IM(0xbdd7d6,.0028),this.scene.add(this.ambient,this.sun,this.sun.target,this.rim,this.sea,this.fire),this.sun.castShadow=!0,this.sun.shadow.bias=-22e-5,this.sun.shadow.normalBias=.052,this.sun.shadow.radius=2.2,this.sun.shadow.mapSize.setScalar(n||"Cinematic"!==o.settings.quality?1024:2048),Object.assign(this.sun.shadow.camera,{left:-34,right:34,bottom:-34,top:34,near:1,far:260}),this.sun.shadow.camera.updateProjectionMatrix(),this.gl.shadowMap.type=t.up;let tS=new z.e(i,()=>o.settings,e=>this.pause(e));this.sim=new b.p(o,tS,r.open,l),tS.enabled=()=>!this.sim.paused,this.sim.time=Math.max(0,o.playtimeMs/1e3),this.clock.value=this.sim.time,r.progress(.81),this.terrain=function(e,a,i,s,o,r,n){let l,c,h,u,d,f,m,p,g,x=Array.from({length:4},()=>new t.$i(3600,3600,0,0)),v=(l=n?8:32,c=n?.5:.25,h=Array.from({length:l},()=>new t.$i(0,0,-99,0)),u=Array.from({length:8},()=>new t.$i(0,0,-99,0)),d=0,f=0,m=-9,p=new Map,{trail:h,ripples:u,n:l,sample(e,t,a,i,s,o=[]){if(e>=m&&e-m<c)return;let r=Math.round(e/c);e<m&&h.forEach(e=>e.set(0,0,-99,0)),m=e;let u=(t,a,i)=>h[d++%l].set(t,a,e,i);if(i>.8&&u(t,a,Math.min(1.2,.12*i+.2)),n||r%2)return;let f=s();f.length||p.clear();let g=3;for(let e of f.slice(0,3)){g--;let t=p.get(e),a=t?Math.hypot(e.x-t.x,e.z-t.z)/(2*c):0;p.set(e,{x:e.x,z:e.z}),a>.8&&u(e.x,e.z,Math.min(.9,.1*a+.2))}for(let e of o)g>0&&0===e.type&&e.speed>2&&(g--,u(e.x,e.z,.45))},onPulse(e,t,a){("wave"===e.kind||"spray"===e.kind||"splash"===e.kind)&&0xcbebec!==e.color&&(-.4>(0,C.v)(e.p)||a)&&u[f++%8].set(e.p.x,e.p.z,t,"splash"===e.kind?1:Math.min(1.5,.35+.04*e.radius))}}),w=function(){if(eX)return eX;let e=new Uint8Array(196e4);for(let t of C.h){let{heights:a,rx:i,rz:s,w:o}=(0,C.W)(t);for(let r=-s;r<=s;r+=2)for(let n=-i;n<=i;n+=2){let l=a[(s+r)*o+n+i],c=1400*Math.floor((t.z+r)/2+700)+Math.floor((t.x+n)/2+700);l>-8&&(e[c]=Math.max(e[c],Math.round(255*(0,C.O)(.8+.1*l))))}}let a=new t.U7(e,1400,1400,t.Tr);return a.magFilter=a.minFilter=t.VV,a.needsUpdate=!0,a.userData.sharedAsset=!0,eX=a,a}(),[y,b,M]=function(e,a,i,s,o,r,n,l,c=!1){let h,u,d=new t.kE(new t.Gu(1130,56,32),new t.Zg({uniforms:{uSky:{value:e.sky},morning:{value:e.dawn},uCloud:{value:e["cloud-noise"]},skyLight:o,tint:r,wind:n,clock:i},side:t.tw,depthWrite:!1,vertexShader:`
      varying vec3 dir;
      void main() {
        dir = position;
        gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0);
      }`,fragmentShader:eZ}));d.renderOrder=10,d.frustumCulled=!1;let f=c?84:220,m=new t.CQ(2500,2500,f,f).rotateX(-Math.PI/2),p=new t.kE(m,new t.Zg({uniforms:{uDepth:{value:a},uSea:{value:e.sea},uFoam:{value:e.foam},uCaustics:{value:e.caustics},uCloud:{value:e["cloud-noise"]},uSky:{value:e.sky},morning:{value:e.dawn},uMirror:{value:null},uFlow:{value:e.flow},uMirrorMatrix:{value:new t.nd},uMirrorOn:{value:0},skyLight:o,tint:r,wind:n,uKeels:{value:s},uTrail:{value:l.trail},uRipple:{value:l.ripples},clock:i},vertexShader:`
      uniform float clock;
      uniform vec4 skyLight;
      uniform vec3 tint;
      uniform float wind;
      varying vec3 vSurface;
      varying float vCrest;
      void main() {
        vec3 pos = position;
        // Concentrate radial resolution near the camera for crisp close-up Gerstner waves
        float edge = max(abs(pos.x), abs(pos.z)) / 1250.0;
        pos.xz *= pow(edge, 1.24);
        pos.xz += cameraPosition.xz;

        float distCam = length(pos.xz - cameraPosition.xz);
        float nearW = 1.0 - smoothstep(45.0, 260.0, distCam);

        // Primary swell (kept strictly synced with Simulation.surface()!)
        float w1 = sin(pos.x * 0.071 + pos.z * 0.021 + clock * 0.92);
        float w2 = cos(pos.z * 0.097 - pos.x * 0.016 + clock * 1.17);
        float w3 = sin(pos.x * 0.032 - pos.z * 0.042 + clock * 0.71);
        float h = wind * (w1 * 0.168 + w2 * 0.106 + w3 * 0.105);
        h += (wind - 1.0) * 0.095 * sin(pos.x * 0.044 + pos.z * 0.029 + clock * 0.61);

        // Subtle Gerstner horizontal trochoidal sharpening (peaks stay sharp, troughs broad)
        float c1 = cos(pos.x * 0.071 + pos.z * 0.021 + clock * 0.92);
        float c3 = cos(pos.x * 0.032 - pos.z * 0.042 + clock * 0.71);
        pos.x += wind * (c1 * 0.09 + c3 * 0.06) * nearW;
        pos.z += wind * (c1 * 0.03 - c3 * 0.07) * nearW;

        // Secondary crisp chop near camera (small amplitude so buoyancy remains accurate)
        float chop = (sin(pos.x * 0.21 - pos.z * 0.16 + clock * 1.85) * 0.032
                    + cos(pos.x * 0.15 + pos.z * 0.24 - clock * 2.12) * 0.024) * wind * nearW;
        pos.y += h + chop;

        vCrest = clamp((h + chop) / max(0.25, wind * 0.36), -1.0, 1.0);
        vSurface = pos;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }`,side:t.Vs,fragmentShader:eQ.replaceAll("TRAIL",String(l.n)).replace("WAKE_SLOT",(h=l.n,u=c?4:5,`
    // Foam left behind by hulls: each slot is a blob that spreads and fades with its own age
    for (int i = 0; i < ${h}; i++) {
      vec4 s = uTrail[i];
      float age = (t - s.z) / ${u.toFixed(1)};
      if (s.w <= 0.0 || age < 0.0 || age >= 1.0) continue;
      vec2 rel = uv - s.xy;
      float r = s.w * (2.0 + 3.2 * age);
      if (dot(rel, rel) > r * r) continue;
      float n = texture2D(uFoam, rel * 0.16 + s.xy * 0.07 + vec2(0.0, t * 0.05)).r;
      float body = 1.0 - smoothstep(0.15, 1.0, length(rel) / r);
      color = mix(color, foamCol, clamp(body * (1.0 - age) * (1.0 - age) * (n * 1.6 + 0.2) * 0.9, 0.0, 0.85));
    }
    // Impact rings: a bright front that travels out and thins
    for (int i = 0; i < 8; i++) {
      vec4 s = uRipple[i];
      float age = t - s.z;
      if (s.w <= 0.0 || age < 0.0 || age > 3.2) continue;
      float d = length(uv - s.xy), front = age * 5.5;
      if (abs(d - front) > 3.0) continue;
      float ring = exp(-pow((d - front) / (0.55 + age * 0.35), 2.0)) + 0.55 * exp(-pow((d - front * 0.62) / (0.5 + age * 0.3), 2.0));
      color = mix(color, foamCol, clamp(ring * s.w * (1.0 - age / 3.2) * 0.55, 0.0, 0.7));
    }
`))}));p.frustumCulled=!1,p.renderOrder=5;let g=c?null:new e$(new t.CQ(1,1),{textureWidth:512,textureHeight:512}),x=p.material.uniforms;g&&(g.rotation.x=-Math.PI/2,g.updateMatrixWorld(),x.uMirror.value=g.material.uniforms.mirrorSampler.value,x.uMirror.value.type=t.HN,x.uMirrorMatrix.value=g.material.uniforms.textureMatrix.value);let v=null,w=!1;return[p,d,(e,t,a,i)=>{if(x.uMirrorOn.value=g&&i?1:0,!g||!i||v===a&&(w=!w))return;v=a;let s=e.shadowMap.needsUpdate;e.shadowMap.needsUpdate=!1,p.visible=!1,g.onBeforeRender(e,t,a,g.geometry,g.material,void 0),p.visible=!0,e.shadowMap.needsUpdate=s}]}(a,w,i,x,s,o,r,v,n);e.add(y,b);let z=function(e){let a=(0,C.r)(118),i=new t.ld,s=[],o=[],r=(e,t,a,i)=>{s.push(...e,...t,...a),o.push(...i,...i,...i)},n=[.94,.93,.9],l=[.22,.26,.3],c=[.85,.84,.8];for(let e of[-1,1])r([0,.03,-.18],[.46*e,.18,-.02],[.44*e,.16,.18],n),r([0,.03,-.18],[.44*e,.16,.18],[0,.02,.16],n),r([.46*e,.18,-.02],[.98*e,.08,.16],[.44*e,.16,.18],l),r([.46*e,.18,-.02],[.92*e,.1,.05],[.98*e,.08,.16],l),r([0,.05,-.34],[.07*e,0,0],[0,0,.26],c),r([0,.01,.22],[.16*e,.02,.48],[.04*e,.01,.42],l);i.setAttribute("position",new t.ki(s,3)),i.setAttribute("color",new t.ki(o,3)),i.computeVertexNormals();let h=new t.aV({vertexColors:!0,roughness:.72,side:t.Vs}),u=new t.YJ(i,h,28);u.frustumCulled=!1,e.add(u);let d=new t.t,f=Array.from({length:28},()=>({angle:a()*C.N,d:44*a()+18,speed:.13*a()+.085,y:34*a()+12,flapPhase:a()*C.N,scale:.78+.52*a()}));return(e,t,a)=>{for(let i=0;i<28;i++){let s=f[i],o=s.angle+s.speed*e,r=Math.max(0,Math.sin(.55*e+s.flapPhase)-.35)/.65,n=Math.sin(7.2*e+s.flapPhase)*r;d.position.set(t+s.d*Math.cos(o),s.y+2.4*Math.sin(2*o)+.12*n,a+s.d*Math.sin(o)),d.rotation.set(.08*Math.cos(2*o),-o,.28+.14*Math.sin(1.5*o)),d.scale.set(s.scale,s.scale*(.85+.95*n),s.scale),d.updateMatrix(),u.setMatrixAt(i,d.matrix)}u.instanceMatrix.needsUpdate=!0}}(e),S=((g=n?new t.ht:new t.aV({roughness:.92,metalness:0,envMapIntensity:.78})).onBeforeCompile=e=>{for(let[t,s]of(e.uniforms.currentClock=i,Object.entries({forest:a.canopy,sandMap:a.sand,grassMap:a.grass,rockMap:a.rock,limeMap:a.limestone,sandN:a["sand-normal"],rockN:a["rock-normal"],grassN:a["grass-normal"],sandR:a["sand-rough"],rockR:a["rock-rough"],caustMap:a.caustics,cloudMap:a["cloud-noise"]})))e.uniforms[t]={value:s};let t="varying vec3 gPos; varying vec3 gWorld; varying vec3 gNorm; varying vec4 biome; varying float vDepth;\n";e.vertexShader=t+"attribute vec4 ecology;\n"+e.vertexShader.replace("#include <begin_vertex>",`#include <begin_vertex>
    gPos = position;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    gWorld = wp.xyz;
    gNorm = normalize(mat3(modelMatrix) * objectNormal);
    biome = ecology;
    vDepth = length((modelViewMatrix * vec4(position, 1.0)).xyz);`),e.fragmentShader=t+`uniform float currentClock;
       uniform sampler2D forest, sandMap, grassMap, rockMap, limeMap, sandN, rockN, grassN, sandR, rockR, caustMap, cloudMap;
       float tWet = 1.0; float tMixG = 0.0; float tMixR = 0.0; vec3 tTriW = vec3(0.0, 1.0, 0.0);
       // A photo's light and dark against its own average (its smallest mip): laid over a colour it adds the photo's detail, not its tone.
       float landGrain(sampler2D photo, vec2 uv, vec2 dx, vec2 dy) {
         return dot(textureGrad(photo, uv, dx, dy).rgb, vec3(0.333)) / max(0.02, dot(textureLod(photo, vec2(0.5), 12.0).rgb, vec3(0.333)));
       }
      `+e.fragmentShader.replace("#include <map_fragment>",`
   vec2 uvG = gPos.xz;
   // Triplanar blending weights for steep cliffs (eliminates stretched rock UVs!)
   vec3 an = abs(gNorm);
   tTriW = pow(an, vec3(4.0));
   tTriW /= max(0.0001, tTriW.x + tTriW.y + tTriW.z);

   // Dual-scale anti-tiling grass & sand sampling
   vec3 grassNear = texture2D(grassMap, uvG * 0.28).rgb;
   vec3 grassFar  = texture2D(grassMap, uvG * 0.067 + vec2(0.37, 0.19)).rgb;
   vec3 detail = mix(grassNear, grassFar, 0.42);

   vec3 sandNear = texture2D(sandMap, uvG * 0.19).rgb;
   vec3 sandFar  = texture2D(sandMap, uvG * 0.043 + vec2(0.61, 0.23)).rgb;
   vec3 sand = mix(sandNear, sandFar, 0.38) * vec3(1.02, 0.94, 0.83);

   // Subtle micro-sparkle coral sand grains in close-up
   float grain = fract(sin(dot(floor(uvG * 38.0), vec2(12.9898, 78.233))) * 43758.5453);
   sand += vec3(0.04, 0.036, 0.028) * smoothstep(0.92, 1.0, grain) * (1.0 - smoothstep(4.0, 22.0, vDepth));

   // Dynamic lapping wet-sand shoreline band (darkened albedo + mirror-glossy roughness below)
   float tide = 0.12 * sin(currentClock * 1.15 + gWorld.x * 0.12 + gWorld.z * 0.09);
   tWet = smoothstep(0.04 + tide, 0.78 + tide, gPos.y);
   sand *= mix(vec3(0.46, 0.43, 0.37), vec3(1.0), tWet);

   // Height-blended grass transition with warm tropical loam edge
   float grassH = biome.x + (detail.r - 0.35) * 0.62;
   tMixG = smoothstep(0.18, 0.76, grassH);
   float loamBand = smoothstep(0.08, 0.34, grassH) * (1.0 - smoothstep(0.34, 0.62, grassH));
   vec3 moss = (detail + vec3(0.008, 0.014, 0.004)) * vec3(0.94, 1.52, 0.78);
   // Subtle golden-olive patch variation across meadows
   float patchN = texture2D(cloudMap, gWorld.xz * 0.008).r;
   moss *= mix(vec3(0.84, 0.94, 0.80), vec3(1.16, 1.08, 0.86), patchN);

   // Triplanar cliff rock blended with coastal limestone strata (early-out skips 4 fetches on flat sand/grass)
   vec3 rock = vec3(0.45);
   if (biome.y > 0.001 || biome.w > 0.001) {
     float rs = 0.115;
     vec3 rockX = texture2D(rockMap, gPos.zy * rs).rgb;
     vec3 rockY = texture2D(rockMap, gPos.xz * rs).rgb;
     vec3 rockZ = texture2D(rockMap, gPos.xy * rs).rgb;
     rock = rockX * tTriW.x + rockY * tTriW.y + rockZ * tTriW.z;
     float strata = 0.5 + 0.5 * sin(gPos.y * 1.35 + patchN * 3.0);
     if (strata > 0.001 && gPos.y > 1.0) {
       vec3 lime = texture2D(limeMap, vec2(uvG.x + uvG.y, gPos.y * 1.6) * 0.08).rgb;
       rock = mix(rock, lime * vec3(0.96, 0.94, 0.88), strata * 0.32 * smoothstep(1.0, 14.0, gPos.y));
     }
   }

   // Distant jungle canopy synthesis on steep ridges (early-out skips fetch within 34 m)
   float farCliffs = smoothstep(34.0, 132.0, vDepth) * smoothstep(2.0, 6.5, gPos.y);
   if (farCliffs > 0.001) {
     vec3 canopy = texture2D(forest, (gPos.xz + vec2(0.47, -0.06) * gPos.y) * 0.013, -1.0).rgb;
     vec3 jungle = canopy * vec3(1.10, 1.24, 1.18) + vec3(0.006, 0.014, 0.008);
     moss = mix(moss, jungle, farCliffs);
     rock = mix(rock, rock * 0.48 + jungle * 0.62, farCliffs * smoothstep(0.32, 0.78, gNorm.y));
   }
   rock *= mix(vec3(0.84, 0.88, 0.78), vec3(0.72, 0.78, 0.74), smoothstep(0.5, 44.0, gPos.y));

   // Height-blended cliff transition (rock pokes crisply through grass!)
   tMixR = clamp((biome.y + max(0.0, rock.g - 0.18) * biome.y * 1.15) * (1.0 - farCliffs * 0.42), 0.0, 1.0);
   vec3 loam = vec3(0.28, 0.21, 0.14);
   vec3 soil = mix(sand, moss, tMixG);
   soil = mix(soil, loam, loamBand * 0.28 * (1.0 - tMixR));
   soil = mix(soil, rock, tMixR);

   // Volcanic basalt on Ceniza (biome.w)
   soil = mix(soil, rock * vec3(0.26, 0.24, 0.25), biome.w);

   ${n?"":`
   // Close-range detail (0.21): within 24 m each ground photo is laid on again about five times smaller, so sand shows grain,
   // turf shows blades and the cliff rock (one photo over 8.7 m) shows its cracks. Only the pixels near the camera pay for it.
   float nearD = 1.0 - smoothstep(6.0, 24.0, vDepth);
   if (nearD > 0.0) {
     vec3 px = dFdx(gPos), py = dFdy(gPos);
     float wR = max(tMixR, biome.w), wS = (1.0 - tMixG) * (1.0 - wR), wG = tMixG * (1.0 - wR), fineD = 0.0;
     // wind ripples: fainter on the wet strand and in drifts of trodden sand, so a beach is not combed from end to end
     float rip = mix(0.3, 1.0, tWet) * mix(0.4, 1.0, smoothstep(0.34, 0.6, textureLod(cloudMap, gWorld.xz * 0.031, 0.0).r));
     if (wS > 0.02) fineD += wS * rip * (landGrain(sandMap, gPos.xz * 0.97, px.xz * 0.97, py.xz * 0.97) - 1.0) * 3.0;
     if (wG > 0.02) fineD += wG * (landGrain(grassMap, gPos.xz * 1.37, px.xz * 1.37, py.xz * 1.37) - 1.0) * 0.8;
     if (wR > 0.02) fineD += wR * (landGrain(rockMap, gPos.zy * 0.53, px.zy * 0.53, py.zy * 0.53) * tTriW.x
       + landGrain(rockMap, gPos.xz * 0.53, px.xz * 0.53, py.xz * 0.53) * tTriW.y
       + landGrain(rockMap, gPos.xy * 0.53, px.xy * 0.53, py.xy * 0.53) * tTriW.z - 1.0);
     soil *= 1.0 + clamp(fineD * 1.3, -0.5, 0.6) * nearD;
   }`}

   // Drifting cloud shadows across island slopes
   float cShadow = smoothstep(0.46, 0.76, texture2D(cloudMap, gWorld.xz * 0.0018 + vec2(currentClock * 0.0042, currentClock * 0.0019)).r);
   soil *= 1.0 - cShadow * 0.22 * smoothstep(-0.2, 1.5, gPos.y);

   // Animated Voronoi optical caustics on submerged seabed (early-out skips 2 fetches on dry land)
   float t = currentClock;
   float submerged = (1.0 - smoothstep(-0.75, -0.04, gPos.y)) * smoothstep(-13.5, -0.9, gPos.y);
   vec3 aqua = vec3(0.22, 0.68, 0.74);
   vec3 caustTerm = vec3(0.0);
   if (submerged > 0.001) {
     float caFade = 1.0 - smoothstep(26.0, 68.0, vDepth);
     if (caFade > 0.001) {
       vec3 ca1 = texture2D(caustMap, gWorld.xz * 0.16 + vec2(t * 0.036, -t * 0.028)).rgb;
       vec3 ca2 = texture2D(caustMap, gWorld.xz * 0.23 - vec2(t * 0.029, t * 0.041)).rgb;
       float caust = (ca1.r * 0.6 + ca2.g * 0.55);
       caustTerm = submerged * aqua * (0.045 + 0.34 * caust) * caFade;
     }
   }
   diffuseColor.rgb = soil * biome.z * (1.0 + submerged * 0.16) + caustTerm;`),n||(e.fragmentShader=e.fragmentShader.replace("#include <normal_fragment_maps>",`
   // Early-out normal sampling skips up to 4-5 unused texture fetches per pixel
   float nFade = 1.0 - smoothstep(55.0, 220.0, vDepth);
   vec3 nrm = vec3(0.0, 0.0, 1.0);
   if (nFade > 0.001) {
     vec3 nSand = (tMixG < 0.999 && tMixR < 0.999) ? texture2D(sandN, gPos.xz * 0.19).xyz * 2.0 - 1.0 : vec3(0.0, 0.0, 1.0);
     vec3 nGrass = (tMixG > 0.001 && tMixR < 0.999) ? texture2D(grassN, gPos.xz * 0.28).xyz * 2.0 - 1.0 : vec3(0.0, 0.0, 1.0);
     vec3 nRock = vec3(0.0, 0.0, 1.0);
     if (tMixR > 0.001) {
       float nrs = 0.115;
       vec3 nRockX = texture2D(rockN, gPos.zy * nrs).xyz * 2.0 - 1.0;
       vec3 nRockY = texture2D(rockN, gPos.xz * nrs).xyz * 2.0 - 1.0;
       vec3 nRockZ = texture2D(rockN, gPos.xy * nrs).xyz * 2.0 - 1.0;
       nRock = nRockX * tTriW.x + nRockY * tTriW.y + nRockZ * tTriW.z;
     }
     nrm = mix(mix(nSand, nGrass, tMixG), nRock, tMixR);
   }
   vec3 change = vec3(-nrm.x, nrm.z - 1.0, nrm.y) * mix(mix(0.6, 0.62, tMixG), 1.05, tMixR) * nFade;
   // the same close-range layer for the relief, so the grain and cracks catch the sun
   float nearN = 1.0 - smoothstep(6.0, 24.0, vDepth);
   if (nearN > 0.0) {
     vec3 px = dFdx(gPos), py = dFdy(gPos);
     float wR = max(tMixR, biome.w), wS = (1.0 - tMixG) * (1.0 - wR), wG = tMixG * (1.0 - wR);
     vec2 fineN = vec2(0.0);
     float rip = mix(0.3, 1.0, tWet) * mix(0.4, 1.0, smoothstep(0.34, 0.6, textureLod(cloudMap, gWorld.xz * 0.031, 0.0).r));
     if (wS > 0.02) fineN += wS * rip * 0.55 * (textureGrad(sandN, gPos.xz * 0.97, px.xz * 0.97, py.xz * 0.97).xy * 2.0 - 1.0);
     if (wG > 0.02) fineN += wG * 0.45 * (textureGrad(grassN, gPos.xz * 1.37, px.xz * 1.37, py.xz * 1.37).xy * 2.0 - 1.0);
     if (wR > 0.02) fineN += wR * 0.8 * ((textureGrad(rockN, gPos.zy * 0.53, px.zy * 0.53, py.zy * 0.53).xy * 2.0 - 1.0) * tTriW.x
       + (textureGrad(rockN, gPos.xz * 0.53, px.xz * 0.53, py.xz * 0.53).xy * 2.0 - 1.0) * tTriW.y
       + (textureGrad(rockN, gPos.xy * 0.53, px.xy * 0.53, py.xy * 0.53).xy * 2.0 - 1.0) * tTriW.z);
     change += vec3(-fineN.x, 0.0, fineN.y) * nearN * 1.3;
   }
   normal = normalize(normal + mat3(viewMatrix) * change);`),e.fragmentShader=e.fragmentShader.replace("#include <roughnessmap_fragment>",`#include <roughnessmap_fragment>
   float rSand = texture2D(sandR, gPos.xz * 0.19).r;
   float rRock = texture2D(rockR, gPos.xz * 0.115).r;
   float rBase = mix(mix(rSand, 0.86, tMixG), rRock, tMixR);
   // Wet shoreline sand & tide-washed coastal rocks gleam with sky reflections!
   float wetGloss = mix(0.14, 1.0, tWet);
   roughnessFactor = clamp(rBase * wetGloss, 0.12, 0.98);`))},g.customProgramCacheKey=()=>n?"islandLO-v3":"islandPBR-v3",g),k=n?new t.CQ(1.6,1.26).translate(0,.432,0):function(){let e=[],a=[],i=[],s=[];for(let t=0;t<3;t++){let o=t/3*Math.PI,r=Math.cos(o),n=Math.sin(o),l=e.length/3;for(let[t,s]of[[-.82,-.18],[.82,-.18],[-.82,1.08],[.82,1.08]]){e.push(t*r,s,t*n),a.push(+(t>0),+(s>0));let o=s>0?1.05:.48;i.push(.96*o,o,.9*o)}s.push(l,l+1,l+2,l+2,l+1,l+3)}let o=new t.ld;return o.setAttribute("position",new t.ki(e,3)),o.setAttribute("uv",new t.ki(a,2)),o.setAttribute("color",new t.ki(i,3)),o.setIndex(s),o.computeVertexNormals(),o}(),D=new t.aV({map:a.tree,alphaTest:.36,color:0x9ab58d,roughness:.78,vertexColors:!n,side:t.Vs}),P=C.h.map(a=>{let i=eK(a,a.id>=26?4:a.id>=8?6:10,S);e.add(i);let s=(0,C.r)(3913*a.id+7),o=new t.YJ(k,D,n?380:1240),r=new t.t,l=new t.Es,c=0;for(let e=0;e<o.count;e++){let e=a.x+(s()-.5)*a.rx*1.98,t=a.z+(s()-.5)*a.rz*1.98,i=(0,C.d)({x:e,z:t},a);if(i<2||6===a.id&&i>46||a.id<8&&70>Math.abs(e-a.x)&&t<a.z-a.rz+69)continue;let n=a.id>=26?4:a.id>=8?6:10,{rx:h,rz:u}=(0,C.W)(a),d=2*h/Math.ceil(2*h/n),f=2*u/Math.ceil(2*u/n),m=(e-a.x+h)%d,p=(t-a.z+u)%f,g=e-m,x=t-p,v=(e,t)=>(0,C.d)({x:g+d*e,z:x+f*t},a),w=m/d+p/f<1?v(0,0)+(v(1,0)-v(0,0))*m/d+(v(0,1)-v(0,0))*p/f:v(1,1)+(v(0,1)-v(1,1))*(1-m/d)+(v(1,0)-v(1,1))*(1-p/f);r.position.set(e,Math.min(i-1,w-1.14),t),r.scale.setScalar(4.7+6.2*s()),r.rotation.y=6.28*s(),r.updateMatrix(),o.setMatrixAt(c,r.matrix);let y=.8+.34*s();o.setColorAt(c,l.setRGB(y*(.92+.14*s()),y,y*(.86+.12*s()))),c++}return o.count=c,o.instanceColor&&(o.instanceColor.needsUpdate=!0),e.add(o),{site:a,low:i,trees:o,high:null}});return{keels:x,wake:v,depth:w,sky:b,reflect:M,update(t,a,s){let o=(0,C.a)(t);for(let a of P){let{site:i,low:r}=a,l=(0,C.I)(t,i)-Math.max(i.rx,i.rz),c=l<(i.id<8?112:78)||o===i&&l<180;a.trees.visible=l>23&&l<(n?390:580),r.visible=!c&&l<(n?455:760),c&&!a.high&&(a.high=eK(i,i.id>=8||!n?2:3,S),e.add(a.high)),a.high&&(a.high.visible=c,c&&a.high.userData.clip?.(s))}z(i.value,a?4100:t.x,t.z)}}}(this.sea,s.textures,this.clock,this.sunDir,this.tint,this.wind,n),this.effects=(h=this.scene,f=new Float32Array(3*(d=n?900:3400)),m=new Float32Array(3*d),p=new Float32Array(3*d),g=new Float32Array(d),x=new Float32Array(d),v=new Float32Array(d),w=new Float32Array(d).fill(-1e3),f.fill(-1e3),M=0,R=new t.ld,U=(0,y.glowTexture)(!0),R.setAttribute("position",new t.f5(f,3)),R.setAttribute("color",new t.f5(m,3)),(B=new t.sy(R,new t.Nj({vertexColors:!0,size:.135,map:U,blending:t.tq,transparent:!0,depthWrite:!1,sizeAttenuation:!0}))).frustumCulled=!1,h.add(B),V=new Float32Array(3*(L=n?220:720)),W=new Float32Array(3*L),j=new Float32Array(3*L),H=new Float32Array(L),q=new Float32Array(L),V.fill(-1e3),Y=0,$=new t.ld,Z=(0,y.smokeTexture)(),$.setAttribute("position",new t.f5(V,3)),$.setAttribute("color",new t.f5(W,3)),(Q=new t.sy($,new t.Nj({vertexColors:!0,size:.85,map:Z,transparent:!0,opacity:.42,depthWrite:!1,sizeAttenuation:!0}))).frustumCulled=!1,h.add(Q),ex=new Float32Array(3*(eg=n?80:280)),ew=new Float32Array(4*eg),eM=new Float32Array(3*eg),ez=new Float32Array(eg),eS=new Float32Array(eg),eD=new Float32Array(eg),eP=new Float32Array(eg),eE=new Float32Array(4*eg),ex.fill(-1e3),e_=0,eT=1,eA=new t.ld,eF=new t.Nj({vertexColors:!0,size:1,map:Z,transparent:!0,depthWrite:!1,sizeAttenuation:!0}),eA.setAttribute("position",new t.f5(ex,3)),eA.setAttribute("color",new t.f5(ew,4)),eA.setAttribute("psize",new t.f5(ez,1)),eF.onBeforeCompile=e=>{e.vertexShader="attribute float psize;\n"+e.vertexShader.replace("gl_PointSize = size;","gl_PointSize = size * psize;")},(eI=new t.sy(eA,eF)).frustumCulled=!1,h.add(eI),eN=[],eR=new t.fa(1,.018,8,64),eU=function(){let e=[],a=[],i=[];for(let t=0;t<=22;t++){let s=t/22,o=-1.325+2.65*s,r=.42*Math.sin(s*Math.PI),n=1.02+.08*Math.sin(s*Math.PI),l=n-r;if(e.push(Math.cos(o)*l,Math.sin(o)*l,0),e.push(Math.cos(o)*n,Math.sin(o)*n,0),a.push(s,0,s,1),t>0){let e=2*t;i.push(e-2,e-1,e,e,e-1,e+1)}}let s=new t.ld;return s.setAttribute("position",new t.ki(e,3)),s.setAttribute("uv",new t.ki(a,2)),s.setIndex(i),s}(),eB=new t.Gu(.16,12,10),eO=(0,C.r)(1931),eL=1,eV=-1e3,ej=0,eG=0,eH=(e,t,a,i,s,o,r,n,l)=>{f.set([e,t,a],3*M),p.set([i,s,o],3*M),m.set([n.r,n.g,n.b],3*M),g[M]=x[M]=r,v[M]=l,w[M]=l>6?eV:-1e3,M=(M+1)%d},eq=(e,t,a,i,s,o,r,n)=>{V.set([e,t,a],3*Y),j.set([i,s,o],3*Y),W.set([n.r,n.g,n.b],3*Y),H[Y]=q[Y]=r,Y=(Y+1)%L},eY=(e,t,a,i,s,o,r,n,l,c,h,u,d)=>{ex.set([e,t,a],3*e_),eM.set([i,s,o],3*e_),ew.set([n.r*eT,n.g*eT,n.b*eT,l],4*e_),eE.set([h,u,d,l],4*e_),ez[e_]=c,eS[e_]=eD[e_]=r,eP[e_]=t-.8,e_=(e_+1)%eg},eJ=new t.Es(0xd2bfa0),e0=new t.Es(9078142),e1=new t.Es(0xd6d1c7),e2=new t.Es(0xdff4f6),e3=new t.Es(0xff8a2b),e5=new t.Es(0xd8ff6e),e4=n?32:128,e8=n?8:24,e6=new t.CQ(1,1).rotateX(-Math.PI/2),e9=new t.VZ(new Float32Array(e4),1),e7=new t.VZ(new Float32Array(e4),1),te=new Float32Array(e4),tt=new Float32Array(e4),e6.setAttribute("aFade",e9),e6.setAttribute("aKind",e7),(ta=new t.p$({transparent:!0,depthWrite:!1,polygonOffset:!0,polygonOffsetFactor:-2,polygonOffsetUnits:-2})).onBeforeCompile=e=>{e.vertexShader="attribute float aFade; attribute float aKind; varying float vFade; varying float vKind; varying vec2 vQ;\n"+e.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\nvFade = aFade; vKind = aKind; vQ = uv;"),e.fragmentShader="varying float vFade; varying float vKind; varying vec2 vQ;\n"+e.fragmentShader.replace("#include <color_fragment>",`#include <color_fragment>
      vec2 e = (vQ - .5) * 2.;
      float r = length(e);
      // a bare footprint: round heel, narrow arch, wide ball, toe pad; the toe points along the travel direction (uv v)
      float heel = length(vec2(e.x / .5, (e.y + .62) / .36)), ball = length(vec2(e.x / .78, (e.y - .12) / .5)), toe = length(vec2((e.x - .16) / .34, (e.y - .86) / .2));
      float foot = max(max(smoothstep(1., .72, heel), smoothstep(1., .72, ball)), smoothstep(1., .72, toe)) * (.8 + .2 * smoothstep(.2, 1., r));
      float m = vKind < .5 ? foot : vKind < 1.5 ? smoothstep(1., .25, r) * (.72 + .28 * sin(vQ.x * 23. + vQ.y * 17.)) : smoothstep(1., .88, r) * smoothstep(.4, .68, r);
      diffuseColor.a *= m * vFade;`)},ta.customProgramCacheKey=()=>"tideborn-marks",ti=new t.YJ(e6,ta,e4),ts=new t.t,to=new t.Es,ti.count=1,ti.frustumCulled=!1,h.add(ti),tr=0,tn=(e,t,a,i,s,o,r,n,l)=>{let c=tr;tr=(tr+1)%e4,ti.count=Math.max(ti.count,c+1),ts.position.set(e,t+.13,a),ts.rotation.set(0,-i,0),ts.scale.set(s,1,o),ts.updateMatrix(),ti.setMatrixAt(c,ts.matrix),ti.setColorAt(c,to.set(n)),e7.array[c]=r,te[c]=ej,tt[c]=l,e9.array[c]=1,ti.instanceMatrix.needsUpdate=!0,ti.instanceColor&&(ti.instanceColor.needsUpdate=!0),e7.needsUpdate=e9.needsUpdate=!0},tl=new t.YJ(new t.kG(.025,.025,.9),new t.aV({color:7031339,roughness:.9}),e8),tc=[],tl.count=0,tl.frustumCulled=!1,h.add(tl),th=(e,a,i)=>{let s=new t.t;s.position.set(a.x,i+.12,a.z),s.lookAt(a.x+(a.x-e.x),i-.5,a.z+(a.z-e.z)),tc.length>=e8&&tc.shift(),tc.push({at:s.position.clone(),quat:s.quaternion.clone(),born:ej})},tu=new t.cE(1,1,1),td=!1,tf=n?64:256,tm=64*!n,tp=new t.YJ(new t.Pg(1,0),new t.aV({roughness:.85,flatShading:!0}),tf),tg=tm?new t.YJ(new t.x5(1,12).rotateX(-Math.PI/2),new t.p$({color:1840914,transparent:!0,opacity:.5,depthWrite:!1,polygonOffset:!0,polygonOffsetFactor:-2,polygonOffsetUnits:-2}),tm):null,tp.count=0,tp.frustumCulled=!1,h.add(tp),tg&&(tg.count=0,tg.frustumCulled=!1,h.add(tg)),tx=0,tv=0,tw=new t.Es(0xffe39a),ty=new t.Es(0x9cf4f0),{pulse:e=>{let{p:a,y:i,kind:s,color:o,angle:r,radius:l,zone:c}=e,u=new t.cE(a.x,i+.98,a.z),d="shot"===s,f="slash"===s,m="storm"===s,p=new t.Es(o);if("print"===s){let e=(td=!td)?-1:1;tn(a.x+.13*Math.cos(r)*e,i,a.z+.13*Math.sin(r)*e,r,.14,.3,0,4865843,25);return}if("stain"===s){i>-.2&&tn(a.x,i,a.z,eO()*C.N,1.4+.5*eO(),1.15+.5*eO(),1,2296584,60);return}if("strike"===s){for(let e=0;e<(n?2:2+4*l);e++)eY(a.x,i+.95,a.z,(eO()-.5)*3,.8+1.6*eO(),(eO()-.5)*3,1.3+.8*eO(),e0,.5,1.6+1.6*l,.9,0,2);for(let e=0;e<24;e++)eH(a.x,i+.95,a.z,(eO()-.5)*10,7*eO(),(eO()-.5)*10,.3+.5*eO(),p,7);return}if("gun"===s){let e=Math.sin(r),s=-Math.cos(r),c=i+.95,u=new t.r$(new t.xK({map:U,color:o,blending:t.tq,transparent:!0,depthWrite:!1}));u.material.color.multiplyScalar(2),u.position.set(a.x+1.4*e,c,a.z+1.4*s),h.add(u),eN.push({mesh:u,age:0,span:.18,start:u.position.clone(),radius:10*l,style:"ring",angle:r,tilt:0});for(let t=0;t<(n?2:5)*Math.min(1,l);t++){let t=(5+15*eO())*l,i=(eO()-.5)*1.4;eY(a.x+.4*e-s*i,c+(eO()-.3)*1.2,a.z+.4*s+e*i,e*t+(eO()-.5)*2.4,.3+1.3*eO(),s*t+(eO()-.5)*2.4,3.2+2.4*eO(),e1,.45,(3+1.8*eO())*l,1.3,0,2.4)}for(let t=0;t<14;t++){let t=6+16*eO();eH(a.x,c,a.z,e*t+(eO()-.5)*4,(eO()-.3)*4,s*t+(eO()-.5)*4,.15+.3*eO(),p,3)}return}if("splash"===s){let e=i+.35;for(let t=0;t<(n?4:11);t++){let t=eO()*C.N,i=1.4*eO();eY(a.x+.3*Math.cos(t),e+.5*eO(),a.z+.3*Math.sin(t),Math.cos(t)*i,7+7*eO(),Math.sin(t)*i,2,e2,.8,1.8+1.6*eO(),.9,13,.4)}for(let t=0;t<(n?2:5);t++){let t=eO()*C.N;eY(a.x,e+.2,a.z,3*Math.cos(t),.3,3*Math.sin(t),2+eO(),e2,.45,2.6,1,0,1.6)}for(let t=0;t<30;t++){let t=eO()*C.N,i=3*eO();eH(a.x,e,a.z,Math.cos(t)*i,4+8*eO(),Math.sin(t)*i,.5+.7*eO(),p,9)}return}if(eV=i>-.2?i:-1e3,"burst"===s&&l>=2&&i>-.2&&tn(a.x,i,a.z,0,.7*l,.7*l,2,1841172,20),"step"!==s&&"spark"!==s&&"hurt"!==s){let a=f?new t.Zg({uniforms:{uColor:{value:new t.Es(o)},uProgress:{value:0}},transparent:!0,depthWrite:!1,blending:t.tq,side:t.Vs,vertexShader:"varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",fragmentShader:`
      uniform vec3 uColor; uniform float uProgress; varying vec2 vUv;
      void main() {
        float head = smoothstep(uProgress - 0.55, uProgress, vUv.x) * (1.0 - smoothstep(uProgress, uProgress + 0.12, vUv.x));
        float edge = pow(max(vUv.y, 0.0), 1.55); // interpolated uv.y can dip below 0 at ribbon edges: pow(<0) = NaN
        float core = smoothstep(0.72, 0.98, vUv.y);
        float fade = sin(clamp(uProgress, 0.0, 1.0) * 3.14159);
        vec3 col = mix(uColor, vec3(1.4, 1.35, 1.25), core * 0.72);
        float alpha = (edge * 0.85 + core * 0.55) * head * fade;
        gl_FragColor = vec4(col * 1.45, alpha);
      }`}):new t.p$({color:o,transparent:!0,opacity:.92,blending:t.tq,depthWrite:!1}),n=new t.kE(f?eU:d?eB:eR,a);n.position.copy(u),d||f||(n.position.y=i+.24);let p=e.dest?new t.cE(e.dest.x,i+.89,e.dest.z):void 0;d||n.rotation.set(-Math.PI/2,0,0),h.add(n);let g=f&&c?ep[c]:null,x=g?g[0]:f?(eL*=-1)*(.28+.24*eO()):0;g&&(n.position.y+=g[4]),eN.push({mesh:n,age:0,span:e.span??(d?.28:f?.26:m?1.8:.68),start:u,end:p,radius:f?1.15*l:l,style:s,angle:r,tilt:x,arrow:d&&p&&l<=1&&0xffac57===o&&i>-.2?i:void 0,...g&&{sy:g[1],roll:g[2],sweep:g[3],yaw:g[5]}})}if("step"===s){let e=i<.22;for(let t=0;t<2;t++)eq(a.x+(eO()-.5)*.25,i+.14,a.z+(eO()-.5)*.25,(eO()-.5)*.6,.35+.45*eO(),(eO()-.5)*.6,.55+.35*eO(),e?e2:eJ)}else if("shot"===s||"burst"===s){let e="burst"===s?10:5;for(let t=0;t<e;t++){let e=eO()*C.N;eq(a.x,i+.9,a.z,1.8*Math.cos(e),.8+1.6*eO(),1.8*Math.sin(e),1.1+.8*eO(),e0)}}else if("wave"===s||"spray"===s){for(let e=0;e<6;e++){let e=eO()*C.N;eq(a.x+.5*Math.cos(e),i+.35,a.z+.5*Math.sin(e),1.6*Math.cos(e),1.1+1.4*eO(),1.6*Math.sin(e),.9,e2)}if("spray"===s&&0xcbebec===o&&!n)for(let e of[-1,1])for(let t=0;t<2;t++){let t=e*(3.5+3*eO()),s=2+3*eO();eY(a.x+Math.cos(r)*e*1.4,i+.3,a.z+Math.sin(r)*e*1.4,Math.cos(r)*t+Math.sin(r)*s,4.5+3.5*eO(),Math.sin(r)*t-Math.cos(r)*s,1.3,e2,.55,.7*l+.6*eO(),.9,13,.4)}}else if("spark"===s&&0!==e.span){let e=new t.kE(eR,new t.p$({color:o,transparent:!0,opacity:.95,blending:t.tq,depthWrite:!1}));e.position.set(a.x,i+1.05,a.z),e.rotation.set(.5*eO(),eO()*C.N,0),h.add(e),eN.push({mesh:e,age:0,span:.32,start:e.position.clone(),radius:1.1*l,style:"ring",angle:r,tilt:0})}let g="step"===s?5:f?26:d?20:m?420:"burst"===s?190:"spark"===s?42:48;for(let e=0;e<g;e++){let e=eO()*C.N,t=m?15*eO():0,o=m?l*eO():.14,r=Math.min(l,12)*eO()*("spark"===s?4.4:3),n="wave"===s||"step"===s||"spray"===s?.13:.96;eH(a.x+Math.sin(e)*o,i+n+t,a.z+Math.cos(e)*o,Math.sin(e)*r,eO()*("step"===s?.85:"spark"===s?4.6:5.8)+1.2*("spark"===s),Math.cos(e)*r,.22+eO()*(m?2:.62),p,"spark"===s?9.5:7)}eV=-1e3},debris:e=>{let{shards:a,soot:i}=(0,em.A)(e),s=new t.t,o=new t.Es;for(let t of a){let a=e.x+t.dx,i=e.z+t.dz,r=tx++%tf;s.position.set(a,(0,C.v)({x:a,z:i})+.5*t.sy,i),s.rotation.set(0,t.yaw,0),s.scale.set(t.sx,t.sy,t.sz),s.updateMatrix(),tp.setMatrixAt(r,s.matrix),tp.setColorAt(r,o.set(t.color))}tp.count=Math.min(tf,tx),tp.instanceMatrix.needsUpdate=!0,tp.instanceColor&&(tp.instanceColor.needsUpdate=!0),i&&tg&&(s.position.set(e.x,e.y+.05,e.z),s.rotation.set(0,e.id,0),s.scale.set(i,1,i),s.updateMatrix(),tg.setMatrixAt(tv++%tm,s.matrix),tg.count=Math.min(tm,tv),tg.instanceMatrix.needsUpdate=!0)},marks:()=>({decals:Array.from(tt).filter((e,t)=>t<ti.count&&ej-te[t]<e).length,arrows:tc.length,shards:tp.count}),tick(e,t){let a=e.j;ej+=t,eT=e.night?.32:1;let i=n?1:3;for(let t=0;t<i;t++){let t=e.night&&!e.below&&!e.diving;eH(a.x+(eO()-.5)*24,e.y+.3+5.2*eO(),a.z+(eO()-.5)*24,(eO()-.5)*(t?.6:.18),t?(eO()-.3)*.45:.11,(eO()-.5)*(t?.6:.18),3.2*eO()+.6,e.below||e.diving?ty:t?e5:tw,0)}if(e.diving&&.55>eO()&&eH(a.x+(eO()-.5)*.45,e.y+.5,a.z+(eO()-.5)*.45,(eO()-.5)*.2,1.4+.9*eO(),(eO()-.5)*.2,1.6,ty,-.5),!e.below&&e.location<8){let t=(0,T.M)(e.location);if(38>(0,C.I)(t,a)){let e=(0,C.v)(t);.72>eO()&&eH(t.x+(eO()-.5)*.42,e+.45,t.z+(eO()-.5)*.42,(eO()-.5)*.7+.25,1.6+2.2*eO(),(eO()-.5)*.7,1.1+1.4*eO(),e3,-.35),.28>eO()&&eq(t.x+(eO()-.5)*.28,e+.85,t.z+(eO()-.5)*.28,.25+(eO()-.5)*.3,1.1+.6*eO(),(eO()-.5)*.3,2.4,e0)}}if(e.storm&&!e.below)for(let t=0;t<(n?22:42);t++)eH(a.x+(eO()-.5)*28,e.y+10+11*eO(),a.z+(eO()-.5)*28,3.4,-31,-2.2,.72,ty,1);if(e.sailing&&e.speed>1){let t=(0,C.O)(e.speed/10,.2,1.5),i=a.aboard>=4,s=(0,C.S)(a,e.boatYaw,i?10.4:2.4),o=(0,C.S)(a,e.boatYaw,i?-9.5:-3);for(let a=0;a<(n?3:7);a++)eH(s.x+(eO()-.5)*1.1,e.surface(s)+.12,s.z+(eO()-.5)*1.1,(2*eO()-1)*t*1.6,2.1*eO()*t,(2*eO()-1)*t*1.6,.55+.3*eO(),ty,4.8);.45>eO()&&eq(o.x,e.surface(o)+.22,o.z,(eO()-.5)*.8,.45,(eO()-.5)*.8,.9,e2)}for(let e=0;e<d;e++)if(g[e]>0){g[e]-=t,p[3*e+1]-=v[e]*t;for(let a=0;a<3;a++)f[3*e+a]+=p[3*e+a]*t,g[e]<=0?f[3*e+a]=-1e3:g[e]<.2&&(m[3*e+a]*=Math.max(0,1-11*t));g[e]>0&&f[3*e+1]<w[e]+.02&&(f[3*e+1]=w[e]+.02,p[3*e+1]=0,p[3*e]*=1-7*t,p[3*e+2]*=1-7*t)}R.attributes.position.needsUpdate=R.attributes.color.needsUpdate=!0;for(let e=0;e<L;e++)if(H[e]>0){H[e]-=t;for(let a=0;a<3;a++)V[3*e+a]+=j[3*e+a]*t,H[e]<=0?V[3*e+a]=-1e3:H[e]<.35&&(W[3*e+a]*=Math.max(0,1-4.5*t));j[3*e]*=1-.9*t,j[3*e+2]*=1-.9*t}$.attributes.position.needsUpdate=$.attributes.color.needsUpdate=!0;let s=e.marine.wind,o=-Math.sin(s.from)*s.strength*.14,r=Math.cos(s.from)*s.strength*.14;for(let e=0;e<eg;e++)if(eS[e]>0){let a=3*e,i=4*e,s=eE[i+1],n=Math.min(1,t*eE[i+2]);eS[e]-=t,eM[a]+=((s?0:o)-eM[a])*n,eM[a+2]+=((s?0:r)-eM[a+2])*n,eM[a+1]+=s?-s*t:(.3-eM[a+1])*n;for(let e=0;e<3;e++)ex[a+e]+=eM[a+e]*t;ez[e]+=eE[i]*t,ew[i+3]=eE[i+3]*(0,C.O)(eS[e]/(.55*eD[e])),(eS[e]<=0||s&&ex[a+1]<eP[e])&&(eS[e]=0,ex[a+1]=-1e3)}if(eA.attributes.position.needsUpdate=eA.attributes.color.needsUpdate=eA.attributes.psize.needsUpdate=!0,ej-eG>=.1){eG=ej;for(let e=0;e<ti.count;e++){let t=te[e]+tt[e]-ej;e9.array[e]=t<=0?0:Math.min(1,t/(.35*tt[e]))}e9.needsUpdate=!0}for(let e=tc.length-1;e>=0;e--)ej-tc[e].born>20&&tc.splice(e,1);tl.count=tc.length,tc.forEach((e,t)=>{ts.position.copy(e.at),ts.quaternion.copy(e.quat),ts.scale.copy(tu).multiplyScalar(Math.min(1,(20-(ej-e.born))/2)),ts.updateMatrix(),tl.setMatrixAt(t,ts.matrix)}),tc.length&&(tl.instanceMatrix.needsUpdate=!0);for(let e=eN.length-1;e>=0;e--){let a=eN[e],i=a.mesh,s=(0,C.O)((a.age+=t)/a.span);if("slash"===a.style)i.material.uniforms.uProgress.value=s,i.scale.setScalar(a.radius*(.88+.24*s)),i.scale.y*=a.sy??1,i.rotation.set(-Math.PI/2+a.tilt,-a.angle+(a.yaw??0)+(s-.5)*(a.sweep??.9),a.roll??.5*a.tilt,"YXZ");else{let e=i.material;if(e.opacity="shot"===a.style&&a.end?.92:Math.sin(Math.PI*s)*("ring"===a.style?.95:.88),a.end){i.position.lerpVectors(a.start,a.end,s),i.position.y+=.72*Math.sin(Math.PI*s),i.scale.setScalar((1.4-.5*s)*(a.radius>=2?2.2:1));let t=i.position;eH(t.x,t.y,t.z,0,.3,0,.24,e.color,0),.6>eO()&&eq(t.x,t.y,t.z,0,.25,0,.45,e0),a.radius>=2&&!n&&.2>eO()&&eY(t.x,t.y,t.z,0,.2,0,.6,e1,.22,.8,.5,0,2)}else i.scale.setScalar(a.radius*(1-(1-s)**2))}s>=1&&(void 0!==a.arrow&&a.end&&th(a.start,a.end,a.arrow),h.remove(i),i.material.dispose(),eN.splice(e,1))}}}),this.beams=(u=this.scene,tb=new Map,tM=new Set,tz=(e,t)=>{t.removeFromParent(),t.material!==ey(t.userData.rarity)&&t.material.dispose(),tb.delete(e)},{sync(e){if(e.length||tb.size){for(let a of(tM.clear(),e)){let e=a.item.uid;tM.add(e);let i=tb.get(e);i||((i=new t.kE(ev,ey(a.item.rarity))).userData={rarity:a.item.rarity},i.position.set(a.x,(0,C.v)({x:a.x,z:a.z}),a.z),i.scale.y=eb(a.item.rarity),u.add(i),tb.set(e,i));let s=b.D-a.age;s<8&&(i.material===ey(a.item.rarity)&&(i.material=ey(a.item.rarity).clone()),i.material.opacity=Math.max(0,s/8))}for(let[e,t]of tb)tM.has(e)||tz(e,t)}},dispose(){for(let[e,t]of tb)tz(e,t)}}),this.sim.emit=e=>{this.effects.pulse(e),this.terrain.wake.onPulse(e,this.sim.time,this.sim.swimming)},this.sim.cut=e=>{var t,a,i;return t=e.x,a=e.z,i=this.sim.time,void ek.cuts[eC++%12].set(t,a,i,1)},this.sim.douse=(e,t)=>{this.courtFx?.douse(e,t,this.t)&&(S.sound.play("water"),this.sim.brief("The bowl hisses out · it relights in a while",1.8))},this.channels=function(e,a,i,s){let o={value:1},r=(0,y.glowTexture)(),n=e=>new t.Zg({uniforms:{swell:{value:a.textures.sea},t:i,day:o,ember:{value:+!!e}},transparent:!0,depthWrite:!1,side:t.Vs,vertexShader:`varying vec2 flow;varying float range;
 void main(){flow=vec2(uv.x,1.-uv.y);range=distance(position,cameraPosition);gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,fragmentShader:`varying vec2 flow;varying float range;uniform sampler2D swell;uniform float t;uniform float day;uniform float ember;
 void main(){float time=t*(1.-.87*ember);vec3 a=texture2D(swell,vec2(flow.x*.374,flow.y*1.41-time*.32)).rgb;
 vec3 b=texture2D(swell,vec2(flow.x*.81+a.g*.05,flow.y*3.29-time*.64)).rgb;
 float alpha=(.36+a.b*.32+b.b*.38)*(1.-smoothstep(.27,.53,abs(flow.x-.5)));
 vec3 ice=mix(vec3(.28,.67,.72),vec3(1.,.98,.89),a.b*.64+b.r*.57)*(.41+day*.59);
 vec3 lava=mix(vec3(.31,.09,.025),vec3(1.,.24,.03),b.b+a.b*.65);
 lava=mix(lava,vec3(1.,.71,.06),smoothstep(.88,1.,a.r));
 gl_FragColor=vec4(mix(ice,lava,ember),alpha*smoothstep(.0,.034,flow.y)*(1.-smoothstep(.88,1.,flow.y))*(1.-smoothstep(155.,640.,range)));
 }`}),l=n(!1),c=n(!0),h=new t.xK({map:r,color:0xbeeee7,opacity:.57,blending:t.tq,depthWrite:!1}),u=[[1,.28,4],[1,.36,3],[2,-.86,3],[3,.75,3],[5,-.06,3],[6,1.4,5],[6,2.14,4],[6,-1.11,6],[6,-2.14,4],[6,.83,3],[8,2.94,5],[9,-2.72,4],[14,-1.7,6],[15,0,4],[16,-2,7],[21,.42,4],[24,-.72,6]].map(([a,i,o],r)=>{let n=C.h[a],u=6===a,d=new t.CQ(1,1,s?4:8,s?80:144),f=d.getAttribute("position"),m=d.getAttribute("uv"),p=new t.kE(d,u?c:l),g=new t.r$(h),x=(0,C.S)(n,i,n.rz),v=.87*Math.min(n.rx,n.rz),w=0,y=(0,C.S)(n,i,.57*v);if(!u)for(let e=.31;e<.96;e+=.028){let t=(0,C.S)(n,i,v*e),a=(0,C.S)(n,i,v*e+9),s=(0,C.d)(t,n),o=s-(0,C.d)(a,n);s>10&&o>w&&(w=o,y=t)}for(let e=0;e<f.count;e++){let t=1-m.getY(e),a=m.getX(e)-.5,s=(0,C.S)(n,i,v*(u?.16+.82*t:.158+1.01*t)),l=(0,C.S)(s,i+Math.PI/2,a*o*(.7+.92*t)+2.12*Math.sin(10*t+r)),c=(0,C.d)(l,n);f.setXYZ(e,l.x,c>.18?c+.26:c+.083,l.z),c<.6&&c>0&&Object.assign(x,l)}g.position.set(x.x,.91,x.z),g.scale.set(16,8,1),e.add(p),u||e.add(g);let b=new t.C9,M=[],z=(0,C.d)(y,n);if(w>3.8&&!u){let a=new t.CQ(1,1,s?3:9,s?13:30),r=a.getAttribute("position"),c=a.getAttribute("uv");for(let e=0;e<r.count;e++){let t=c.getX(e)-.5,a=1-c.getY(e),s=(0,C.S)((0,C.S)(y,i,a*a*9.8),i+.5*Math.PI,t*o*(.75+.86*a));r.setXYZ(e,s.x,Math.max((0,C.d)(s,n)+.47,z-w*a*.91)+.13*Math.sin(14*t+5*a),s.z)}let u=new t.kE(a,l);u.renderOrder=7,b.add(u);for(let e=0;e<(s?3:7);e++){let e=new t.r$(h.clone());M.push(e),b.add(e)}e.add(b)}return{stream:p,plume:g,site:n,id:r,hot:u,curtain:b,spray:M,theta:i,lip:y,lipH:z,plunge:w,width:o}}),d=new t.C9,f=new t.r$(new t.xK({map:r,color:0xff5b24,blending:t.tq,transparent:!0,opacity:.64,depthWrite:!1})),m=C.h[6],p=(0,C.d)(m,m);d.position.set(m.x,p+24,m.z),e.add(d),f.scale.setScalar(121),d.add(f);let g=new t.xK({map:r,color:9979186,depthWrite:!1,transparent:!0,opacity:.49}),x=new t.xK({map:r,color:4472380,depthWrite:!1,transparent:!0,opacity:.49});for(let e=0;e<24;e++)d.add(new t.r$(e<4?g:x));let v=(0,C.r)(42112),w=[0xe4bb47,4444367,0xc6eddc,0xe47749],b=new t.ht({color:0xffffff}),M=new t.Gu(1,7,5),z=new t.e0(.083,.19,4).rotateZ(.5*Math.PI),S=new t.YJ(M,b,26),k=new t.YJ(z,b,26);S.frustumCulled=k.frustumCulled=!1,S.visible=k.visible=!1,S.instanceMatrix.setUsage(t.DT),k.instanceMatrix.setUsage(t.DT);let D=[],P=new t.Es;for(let e=0;e<26;e++)P.setHex(w[e%4]),S.setColorAt(e,P),k.setColorAt(e,P),D.push(.69+1.23*v());S.instanceColor&&(S.instanceColor.needsUpdate=!0),k.instanceColor&&(k.instanceColor.needsUpdate=!0),e.add(S,k);let E=new t.t,_=new t.cE(-5e3,0,0);return e=>{let t=e.time,a=e.j;for(let{stream:e,plume:i,site:r,id:n,hot:l,curtain:c,spray:h,theta:d,lip:f,lipH:m,plunge:p,width:g}of(o.value=(0,C.m)(a.hour),u)){if(e.visible=(0,C.I)(r,a)<r.rx+355,c.visible=e.visible&&(0,C.I)(f,a)<(s?132:215),c.visible)for(let e=0;e<h.length;e++){let a=(.76*t+e/h.length)%1,i=Math.sin(2.31*e+1.4*t)*a*g,s=(0,C.S)((0,C.S)(f,d,7+10*a),d+.5*Math.PI,i),o=h[e];o.position.set(s.x,Math.max(m-p,(0,C.d)(s,r))+1.1+4.2*a,s.z),o.scale.setScalar(2+11*a),o.material.opacity=.47*(1-a)}e.visible&&!l&&(i.scale.x=12+2.3*Math.cos(1.63*t+n),i.visible=(0,C.I)(r,a)<r.rx+223)}if(d.visible=794>(0,C.I)(m,a),d.visible)for(let e=1;e<d.children.length;e++){let a=(e/24+.019*t)%1,i=d.children[e];i.position.set(29*a*a+12*Math.sin(16*e+.17*t)*a,148*a,20*Math.cos(e+.12*t)*a),i.material.opacity=.82*(1-a),i.scale.setScalar(57+104*a)}if(S.visible=k.visible=e.diving&&s,S.visible){Math.hypot(a.x-_.x,a.z-_.z)>20&&_.set(a.x+6*Math.sin(a.yaw),-4,a.z-6*Math.cos(a.yaw));for(let e=0;e<26;e++){let a=.31*t+.48*Math.cos(e)+.09*e,i=D[e],s=_.x+4*Math.sin(a),o=_.y+1.12*Math.cos(1.43*a+e),r=_.z+2.16*Math.cos(a)+Math.sin(3.11*e),n=a+.17*Math.sin(e+14*t);E.position.set(s,o,r),E.rotation.set(0,n,0),E.scale.set(.18*i,.078*i,.041*i),E.updateMatrix(),S.setMatrixAt(e,E.matrix),E.position.set(s-.17*Math.cos(n)*i,o,r+.17*Math.sin(n)*i),E.scale.setScalar(i),E.updateMatrix(),k.setMatrixAt(e,E.matrix)}S.instanceMatrix.needsUpdate=k.instanceMatrix.needsUpdate=!0}}}(this.sea,s,this.clock,this.low),this.ecology=function(e,a){let i=new t.Gu(1,a?10:18,a?7:12),s=e=>new t.aV({color:e,roughness:.82}),o=[s(7032887),s(0x9e805e),s(0xa9987f),s(2432540),s(9724751),s(5195068)],[r,n,l,c,h,u]=[0,1,2,3,4,5],d=[0,0,0,0,0,0],f=[],m=(e,a,i,s,o,r,n,l)=>{let c=new t.t;return c.position.set(i,s,o),c.scale.set(r,n,l),e.add(c),d[a]++,f.push({node:c,mat:a}),c},p=[...Array.from({length:a?6:14},(e,a)=>({...function(e){f=[];let a=new t.C9,i=e?u:r,s=[];m(a,i,0,.6,.01,.27,.28,.63),m(a,e?i:n,0,.65,-.34,.224,.25,.3);let o=new t.C9;for(let t of(o.position.set(0,.69,-.43),a.add(o),m(o,i,0,-.01,-.105,.16,.17,.21),m(o,l,0,-.075,-.273,.106,.088,.142).rotation.x=e?-.38:-.2,m(o,c,0,-.107,-.369,.076,.061,.06),[-1,1]))m(o,c,.109*t,.02,-.212,.023,.025,.021),m(o,i,.106*t,.135,-.035,.047,.089,.047).rotation.z=-(.34*t),m(o,l,.111*t,.143,-.059,.028,.05,.013).rotation.z=-(.32*t);for(let e of[-.34,.39])for(let o of[-.16,.16]){let r=new t.C9;r.position.set(o,.47,e),a.add(r),s.push(r),m(r,i,0,-.13,0,.084,.17,.093),m(r,c,0,-.37,-.023,.056,.129,.064),m(r,c,0,-.45,-.048,.064,.04,.087)}let h=new t.C9;if(h.position.set(0,.65,.53),a.add(h),e)m(h,i,0,-.045,.08,.068,.054,.11);else for(let e=0;e<10;e++)m(h,e%2?n:r,0,.067*e,.09+.064*e,.075-.003*e,.102,.095).rotation.x=-.62;return e?a.scale.setScalar(1.54):a.scale.setScalar(.58),{obj:a,legs:s,head:o,tail:h,parts:f}}(a%3==0),type:"forest"})),...Array.from({length:a?8:20},()=>({...function(){f=[];let e=new t.C9,a=[];for(let i of(m(e,h,0,.1,0,.16,.075,.115),[-1,1])){m(e,c,.067*i,.17,-.065,.015,.02,.015),m(e,h,.17*i,.107,-.123,.062,.052,.071).rotation.y=.45*i;for(let s=0;s<4;s++){let o=new t.C9;o.position.set(.085*i,.084,.074-.048*s),e.add(o),a.push(o),m(o,h,.063*i,0,0,.085,.015,.017).rotation.z=.22*i,m(o,u,.135*i,-.028,0,.06,.012,.014).rotation.z=-(.52*i)}}return{obj:e,legs:a,head:void 0,tail:void 0,parts:f}}(),type:"shore"}))].map((e,t)=>({...e,anchor:{x:0,z:0},p:{x:0,z:0},seed:2.399*t,lastYaw:0,live:!1,scare:0,base:e.obj.scale.x}));for(let e of p)e.obj.visible=!1;let g=o.map((s,o)=>{let r=new t.YJ(i,s,Math.max(1,d[o]));return r.count=0,r.castShadow=!a,r.receiveShadow=!0,r.frustumCulled=!1,r.instanceMatrix.setUsage(t.DT),e.add(r),r}),x=[0,0,0,0,0,0],v=new t.Gu(1,a?8:12,7),w=new t.aV({color:9882054,roughness:.32,metalness:.18}),y=new t.e0(.07,.19,4).rotateX(-Math.PI/2),b=a?28:80,M=new t.YJ(v,w,b),z=new t.YJ(y,w,b);for(let a of[M,z])a.frustumCulled=!1,a.instanceMatrix.setUsage(t.DT),e.add(a);let S=new t.t,k=new t.Es,D=(0,C.r)(7243),P=Array.from({length:b},(e,t)=>({u:14*D()-7,v:5.5*D()-2.75,h:2.2*D(),phase:D()*C.N,scale:.57+1.2*D(),color:[0xd8b963,8640730,0xe89b67,0xa7cbb8][t%4]}));P.forEach((e,t)=>{k.setHex(e.color),M.setColorAt(t,k),z.setColorAt(t,k)});let E=-1,_=0,T=null,A=0,F=0,I=new Map;return e=>{let t=e.j,a=e.time,i=Math.min(.05,Math.max(0,a-_));_=a;let s=(0,C.a)(t).id;for(let o of(s!==E&&function(e){E>=0&&I.set(E,p.map(e=>({...e.p}))),E=e;let t=(0,C.r)(9227*e+127),a=C.h[e];for(let i of p){i.live=!1;let s="shore"===i.type;if(s||!(a.peak<40)&&6!==e)for(let o=0;o<35;o++){let o=s?(0,C.S)(a,t()*C.N,.72*a.rz+.39*a.rx*t()):e<8?(0,C.t)(e,(.5>t()?-1:1)*(21+58*t()),71+78*t()):(0,C.S)(a,t()*C.N,.21*a.rz+t()*a.rz*.55),r=(0,C.d)(o,a);if(s?r>-.1&&r<3.1:r>5&&r<85){i.anchor=i.p=o,i.live=!0;break}}}let i=I.get(e);i&&p.forEach((e,t)=>{e.live&&20>(0,C.I)(i[t],e.anchor)&&(e.p=i[t])})}(s),x[0]=x[1]=x[2]=x[3]=x[4]=x[5]=0,p)){let s=(0,C.I)(o.p,t),r="shore"===o.type,n=r?43:106,l=1-(0,C.k)(n-12,n,s);if(o.obj.visible=!e.below&&o.live&&l>0&&!e.diving,!o.obj.visible)continue;o.obj.scale.setScalar(o.base*l),e.combat.strike>.8&&s<4&&(o.scare=1.6),o.scare=Math.max(0,o.scare-i);let c=(0,C.S)(o.anchor,a*(r?.36:.16)+o.seed,r?1.55:4.7),h=(s<(r?2.3:9)||o.scare>0)&&!e.sailing,u=h?(0,C.c)(t,o.p):(0,C.c)(o.p,c),d=h?r?1.58:4.2:(.64+.29*Math.sin(o.seed+.4*a))*(r?.65:1.48),f=(0,C.S)(o.p,u,d*i);20>(0,C.I)(f,o.anchor)&&(0,C.v)(f)>-.22&&(o.p=f),o.lastYaw+=Math.atan2(Math.sin(u-o.lastYaw),Math.cos(u-o.lastYaw))*Math.min(1,5.8*i);let m=a*(h?14:7.2)+o.seed;o.obj.position.set(o.p.x,(0,C.v)(o.p)+.026*Math.sin(2*m)*(r?.37:1),o.p.z),o.obj.rotation.set(r?0:.034*Math.sin(m),-o.lastYaw-(r?.5*Math.PI:0),0),o.legs.forEach((e,t)=>{let a=m+t%2*Math.PI+1.4*(t>1);r?e.rotation.y=.42*Math.sin(a+.67*t):e.rotation.x=Math.sin(a)*(.29+.32*!!h)}),o.head&&(o.head.rotation.x=.13*Math.sin(1.3*a+o.seed)),o.tail&&(o.tail.rotation.y=.23*Math.sin(.44*m)),o.obj.updateMatrixWorld(!0);for(let e=0;e<o.parts.length;e++){let t=o.parts[e];g[t.mat].setMatrixAt(x[t.mat]++,t.node.matrixWorld)}}for(let e=0;e<6;e++){let t=g[e],a=x[e];t.count=a,t.visible=a>0,a>0&&(t.instanceMatrix.clearUpdateRanges(),t.instanceMatrix.addUpdateRange(0,16*a),t.instanceMatrix.needsUpdate=!0)}if(F+=Math.max(0,e.marine.catchCount-A),A=e.marine.catchCount,M.visible=z.visible=e.diving||e.field?.mode==="fishing"&&e.sailing,!M.visible){T=null,F=0;return}(!T||(0,C.I)(T,t)>38)&&(T=(0,C.S)(t,e.facing,9));let o=T,r=.33*a;for(let e=0;e<b;e++){let t=P[e],i=e<F?0:1,s=r+.17*t.phase,n=o.x+8*Math.cos(s)+t.u,l=o.z+6*Math.sin(s)+t.v,c=Math.max((0,C.v)({x:n,z:l})+.32,-1.35-1.64*t.h+.28*Math.sin(.92*a+t.phase));S.position.set(n,Math.min(-.34,c),l);let h=Math.atan2(-(8*Math.sin(s)),-(6*Math.cos(s)));S.rotation.set(0,-h,0),S.scale.set(.08*t.scale*i,.11*t.scale*i,.26*t.scale*i),S.updateMatrix(),M.setMatrixAt(e,S.matrix),S.position.x-=.22*Math.sin(h)*t.scale,S.position.z+=.22*Math.cos(h)*t.scale,S.rotation.y+=.31*Math.sin(8*a+t.phase),S.scale.setScalar(.9*t.scale*i),S.updateMatrix(),z.setMatrixAt(e,S.matrix)}M.instanceMatrix.needsUpdate=z.instanceMatrix.needsUpdate=!0}}(this.sea,this.low),this.reef=function(e,a){let i=e=>{let t=(0,eW.M)(e);for(let t of e)t.dispose();return t},s=(0,C.r)(30551),o=[],r=new t.cE(0,1,0),n=new t.cE,l=(e,i,s)=>{let n=i.clone().sub(e),l=new t.as().setFromUnitVectors(r,n.clone().normalize()),c=new t.o1(.39*s,s,n.length(),a?5:8,1);c.applyQuaternion(l).translate(...e.clone().lerp(i,.5).toArray()),o.push(c),a||o.push(new t.Gu(.47*s,8,5).translate(...i.toArray()))},c=new t.cE;for(let e=0;e<(a?7:12);e++){let a=2.39*e,i=.22+.65*s(),o=.22+.29*s(),r=new t.cE(Math.sin(a)*o*.36,.43*i,Math.cos(a)*o*.36),n=new t.cE(Math.sin(a)*o,i,Math.cos(a)*o);l(c,r,.061),l(r,n,.046),e%3!=0&&l(r,n.clone().add(new t.cE(.16*Math.sin(a+.7),-.1,.19*Math.cos(a+.7))),.031)}let h=i(o),u=new t.Gu(1,a?13:21,a?8:14),d=u.attributes.position;for(let e=0;e<d.count;e++){n.fromBufferAttribute(d,e);let t=1+.074*Math.sin(24.4*n.x+8.1*n.y)*Math.sin(16.3*n.z-9*n.y);d.setXYZ(e,.44*n.x*t,Math.max(-.025,.3*n.y*t+.14),.44*n.z*t)}u.computeVertexNormals();let f=[];for(let e=0;e<9;e++){let a=2.39*e,i=.35+.48*s(),o=.028+.035*s(),r=[],n=new t.cE(Math.cos(a),0,-Math.sin(a));for(let e=0;e<=9;e++){let s=e/9,l=new t.cE(Math.sin(a)*(.065+s*s*.33),i*s,Math.cos(a)*(.065+s*s*.33)),c=o*Math.max(.009,Math.sin(s*Math.PI)**.58);r.push(...l.clone().addScaledVector(n,-c).toArray(),...l.clone().addScaledVector(n,c).toArray())}let l=new t.ld,c=[];for(let e=0;e<9;e++)c.push(2*e,2*e+1,2*e+2,2*e+1,2*e+3,2*e+2);l.setAttribute("position",new t.ki(r,3)),l.setIndex(c),l.computeVertexNormals(),f.push(l)}let m=i(f),p=a?192:412,g=[new t.aV({roughness:.83,color:0xcfc5ac,side:t.Vs}),new t.aV({roughness:.91,color:0xb3aa93}),new t.aV({roughness:.62,color:0x9bb39a,side:t.Vs})],x=[[],[],[]],v=[h,u,m].map((a,i)=>{let s=new t.YJ(a,g[i],p);return s.count=0,s.visible=!1,s.receiveShadow=!1,s.frustumCulled=!1,e.add(s),s}),w=[[0xe29179,0xbf665d,0xf1ac6a,9800664,0xdb805a],[0xbfaa87,0x9a8872,9414026,0xa6937a],[8692830,7309648,5865822,6588250]],y=new t.t,b=new t.Es,M=1/0,z=1/0;return e=>{let t=e.swimming||e.diving;for(let e of v)e.visible=t;if(!t)return;let i=e.j,s=Math.floor(i.x/21),o=Math.floor(i.z/21);if(s===M&&o===z)return;for(let e of(M=s,z=o,x))e.length=0;let r=a?1:2;for(let e=-r;e<=r;e++)for(let t=-r;t<=r;t++){let i=s+e,r=o+t,n=(0,C.r)((77213*i^118033*r)>>>0);for(let e=0;e<(a?29:38);e++){let e=21*(i+n()),t=21*(r+n()),a=(0,C.d)({x:e,z:t});if(a>-.98||a<-11.9||Math.abs((0,C.d)({x:e+1,z:t+1})-a)>.9)continue;let s=.27>n()?0:.48>n()?1:2;x[s].push({x:e,y:a-.03,z:t,s:Math.min(-(.75*a),(.4+n()**2*1.68)*(1===s?1.48:1)),yaw:n()*C.N,hue:Math.floor(n()*w[s].length)})}}x.forEach((e,t)=>{e.sort((e,t)=>(e.x-i.x)**2+(e.z-i.z)**2-((t.x-i.x)**2+(t.z-i.z)**2));let a=v[t],s=Math.min(p,e.length);for(let i=0;i<s;i++){let s=e[i];y.rotation.set(0,s.yaw,0),y.position.set(s.x,s.y,s.z),y.scale.setScalar(s.s),y.updateMatrix(),a.setMatrixAt(i,y.matrix),a.setColorAt(i,b.setHex(w[t][s.hue]))}a.count=s,a.instanceMatrix.needsUpdate=!0,a.instanceColor&&(a.instanceColor.needsUpdate=!0)})}}(this.sea,this.low),this.sim.field?.clearing&&this.buildTrialCourt(this.sim.field.clearing),this.cast=function(e,a,i){let s=e=>a.models.sovereign.getObjectByName(e).clone(),o=e=>a.craft.getObjectByName(e).clone(),r=(0,y.glowTexture)(),n=new k.Actor(a.models.amana,e,r,1),l=s("Shawl"),c=s("Hairfall");n.figure.getObjectByName("Torso").add(l),n.figure.getObjectByName("Head").add(c),l.scale.set(.856,.86,.96),l.position.y=.061,c.scale.set(.97,1,1.04),n.root.scale.set(.91,1.025,.97),c.traverse(e=>{e instanceof t.kE&&(e.material.roughness=.73)}),n.figure.traverse(e=>{e instanceof t.kE&&(e.castShadow=!i,e.receiveShadow=!0)});let h=s("Hairfall");h.traverse(e=>{e instanceof t.kE&&(e.material=new t.aV({color:9995890,roughness:.9}))}),h.scale.set(.84,.76,.71);let u=new k.Actor(a.models.amana,e,r,.96);u.tint(0xffe1b3,0);let d=s("Shawl");d.scale.set(.9,.92,.92),d.position.y=.037,u.figure.getObjectByName("Torso").add(d),u.figure.getObjectByName("Head").add(h),u.figure.getObjectByName("Braid").scale.setScalar(1e-4);let f=Array.from({length:7},(e,i)=>{let s=function(e,a){let i=new t.C9,s=new t.aV({color:0xffda85,metalness:.45,roughness:.36}),o=new t.aV({color:8799273,roughness:.78}),r=(e,a,s,o)=>{let r=new t.kE(new t.o1(.8*s,s,o,8),e);return r.position.set(.026,-.26,a),r.rotation.x=Math.PI/2,i.add(r),r};if(1===a||3===a){let t=e.craft.getObjectByName(1===a?"CarvedClub":"IslandBow").clone();1===a?t.position.y=.172:t.rotation.x=-.19,i.add(t)}else if(0===a){r(o,.05,.026,1.84);for(let e=0;e<5;e++)r(s,-.661-.037*e,.039,.024);let a=e.models.sovereign.getObjectByName("SunRelief").clone();a.scale.setScalar(.198),a.rotation.y=Math.PI/2,a.position.set(0,-.26,-.991),i.add(a);let n=new t.kE(new t.R6(.072,2),new t.p$({color:7274479}));n.position.copy(a.position),i.add(n)}else{let e=4===a?.25:6===a?.69:2===a?1.62:1.09;r(o,0,.023,e),r(s,-e/2,.05,.23).scale.x=.51}return i}(a,i);return s.name="Weapon"+i,n.figure.getObjectByName(3===i?"HandL":"HandR").add(s),s}),m=new t.t;m.name="Back",m.position.set(.02,.12,.29),m.rotation.set(-1.25,.35,0),n.figure.getObjectByName("Torso").add(m);let p=1,g=1,x=0,v={x:0,z:0},w=[],b=[],M=new Map,z=new Map,R=new Map,U=new Map,B=new WeakMap,L=new WeakMap,V={x:0,z:0},W=0,j=0,H=0,q=(o,n,l,c,h,u,d,f,m,p={})=>{let g,x=u?b:w,y=u?j++:W++;if(!x[y]){let o=new k.Actor(u?a.models.expedition:a.models.villager,e,r);x.push(o),o.figure.traverse(e=>{e instanceof t.mN&&(e.castShadow=!i)});let n=s("Crest"),l=s("Mantle");o.figure.getObjectByName("Head")?.add(n),o.figure.getObjectByName("Torso")?.add(l),u&&n.position.set(0,.165,0);let c=new t.C9;if(u){let e=new t.kE(new t.o1(.275,.306,.054,18).rotateX(Math.PI/2),new t.aV({color:8861734,roughness:.62,metalness:.28})),a=new t.kE(new t.fa(.292,.024,6,21),new t.aV({color:0xe7bc75,roughness:.49,metalness:.71})),i=new t.kE(new t.R6(.104),a.material);c.add(e,a,i),c.position.set(-.051,-.19,-.155),c.rotation.set(-.66,.55,.26),o.figure.getObjectByName("HandL")?.add(c)}let h=u?K.map(e=>a.arms.getObjectByName(e).clone()):[];for(let e of h)o.figure.getObjectByName("HandR")?.add(e);let d=["ArmL","ElbowL","ArmR","ElbowR"].map(e=>o.figure.getObjectByName(e));B.set(o,{crest:n,cape:l,guard:c,arms:h,kit:new Map,limbs:d})}let M=x[y],z=B.get(M);M.root.visible=!0,M.root.position.set(o.x,n,o.z),M.root.rotation.y=-l,M.root.scale.setScalar((p.boss?1.15:p.small?.77:.95+.1*Math.abs(Math.sin(d)))*(p.fade??1)*(p.size??1));let S=a.kit?p.kit:void 0,D=S?.right?-1:p.kit?0:p.weapon??(u?0:-1);if(z.arms.forEach((e,t)=>{e.visible=t===D,t===D&&(e.position.lerpVectors(et[t].p,J,M.fight),e.quaternion.slerpQuaternions(et[t].q,eu.identity(),M.fight).slerp(ee,M.slash))}),!p.death&&!p.rowing&&!p.down&&(0,C.I)(o,v)<(i?12:25)){let e=(0,C.v)(o);.25>Math.abs(e-n)?M.slope(((0,C.v)({x:o.x+.18,z:o.z})-e)/.18,((0,C.v)({x:o.x,z:o.z+.18})-e)/.18):M.slope(0,0)}else M.slope(0,0);if(z.kit.forEach(e=>e.visible=!1),S&&a.kit)for(let e of[S.right,S.left,...S.worn??[]]){if(!e)continue;let t=z.kit.get(e);if(!t){let i=a.kit.getObjectByName(e);if(!i)continue;t=i.clone(),M.figure.getObjectByName(es[e][0])?.add(t),z.kit.set(e,t)}t.visible=!0,el.includes(e)&&(g=e),e!==S.right?(t.position.copy(er[e]),t.quaternion.copy(eo[e])):S.aim?(t.position.lerpVectors(er[e],ei.p,p.aim??0),t.quaternion.slerpQuaternions(eo[e],ei.q,p.aim??0)):(t.position.lerpVectors(er[e],J,M.fight),t.quaternion.slerpQuaternions(eo[e],eu.identity(),M.fight).slerp(ee,M.slash))}z.crest.visible=!!p.boss||!!p.elite&&(d%3==0||!!p.crest),z.cape.visible=!!p.elite||!!p.boss,z.guard.visible=!!u&&!p.shade&&(!!p.boss||d%2==0)&&!g&&!S?.left,z.guard.scale.setScalar(p.boss?1.24:1),z.cape.scale.set(.84,.93,.94),z.cape.position.y=.04;let P=p.shade?2299974:u?p.boss?0xff936a:p.tint??0xffffff:[0xffddba,0xffcfbe,0xd6ffef,0xd8ddff,0xffeed4,0xeebaa0][Math.abs(d)%6];M.tint(P,4984180*!!p.shade),M.pose(f,m,c,h,{boat:p.rowing,rowing:Math.sin(p.rowPhase??3.2*m+.4)*(0,C.O)(c/4),flash:p.hurt,dead:p.death,fall:p.fall,brace:(p.wind||0)>0||!!p.guarding,attack:u&&!p.calm,inBattle:u&&!p.calm,stun:p.stun,heavy:p.heavy,zone:p.zone,guardZone:p.guardZone,guarding:p.guarding,hitZone:p.hitZone,blockFx:p.blockFx,down:p.down,talking:p.talking});let[E,_,T,A]=z.limbs,F=!g||p.death||p.down?0:g===S?.right&&S.aim?p.aim??0:1;if(F>0&&E&&g){let e=en[g];E.rotation.set((0,C.y)(E.rotation.x,e?e[0]:T?.rotation.x??0,F),(0,C.y)(E.rotation.y,0,F),(0,C.y)(E.rotation.z,e?e[1]:.35-(T?.rotation.z??0),F)),_&&(_.rotation.x=(0,C.y)(_.rotation.x,e?e[2]:A?.rotation.x??0,F))}return z.cape.rotation.set(.62*M.inertiaPitch,.18*M.inertiaRoll,.48*M.inertiaRoll),z.crest.rotation.set(.3*M.inertiaPitch,0,.3*M.inertiaRoll),M},Y=(t,a,i,s=0,o=0,r=1)=>{let n=R.get(t)||[],l=U.get(t)||0;n[l]||(n[l]=a(),e.add(n[l]),R.set(t,n)),U.set(t,l+1);let c=n[l];return c.position.set(i.x,s,i.z),c.visible=!0,c.scale.setScalar(r),c.rotation.set(0,-o,0),c},$=new t.cE,Z=new t.cE(0,0,1);function Q(e,t,a,i){let s=(e,i)=>Math.max(t.floor({x:a.x+e,z:a.z+i}),-.72);$.set(s(-i,0)-s(i,0),2*i,s(0,-i)-s(0,i)).normalize(),e.quaternion.setFromUnitVectors(Z,$)}function em(e,a,i,s,o,r){Q(Y(e,()=>new t.kE(new t.qZ(.93,1,44),new t.p$({color:a,side:t.Vs,transparent:!0,opacity:.75,depthWrite:!1})),s,o,0,r),i,s,r)}function ep(e,a,i,s,o=.8){return Y("glow"+s,()=>new t.r$(new t.xK({map:r,color:s,depthWrite:!1,opacity:o,transparent:!0,blending:t.tq})),e,a,0,i)}let eg=new Map,ex=new Map,ev=new Map,ew=new Set,ey=new WeakMap,eb=0,eM=1/0,ez=(t,s,o,r,n,l,c,h)=>{let u=G(s.model,a.compact);if("string"==typeof u)return!1;let d=u.meta.file,f=eg.get(t);if(!f&&!("hp"in t)){for(let[e,a]of eg)if("hp"in e&&e.hp<=0&&e.name===t.name&&e.index===t.index&&!ew.has(e)){eg.delete(e),f=a;break}}if(!f)if(f=ex.get(d)?.pop())f.reset();else{if((ev.get(d)??0)>=4+h)return!1;f=new X(u),e.add(f.root),ev.set(d,(ev.get(d)??0)+1)}return eg.set(t,f),ew.add(t),f.root.visible=!0,f.root.position.set(o.x,r,o.z),f.root.rotation.y=-n,f.look((s.scale??1)*(t.size??1),s.tint??1,t.tint,"hog"===s.model?9:1.5),f.pose(l,c,!i&&c.dist<25),!0},eS=(e,t,a)=>{if((0,C.I)(e,v)>=(i?12:25))return[0,0];let s=(0,C.v)(e);if(Math.abs(s-t)>.25)return[0,0];let o=((0,C.v)({x:e.x+.18,z:e.z})-s)/.18,r=((0,C.v)({x:e.x,z:e.z+.18})-s)/.18;return[Math.atan(o*Math.sin(a)-r*Math.cos(a)),Math.atan(o*Math.cos(a)+r*Math.sin(a))]},ek=new WeakMap,eC=new t.ld,eD=new t.ki(new Float32Array(72),3);eD.setUsage(t.DT),eC.setAttribute("position",eD);let eP=new t.DL(eC,new t.NQ({color:0xe2d6b7,transparent:!0,opacity:.72}));eP.visible=!1,eP.frustumCulled=!1;let eE=new t.kE(new t.Gu(.17,12,8),new t.aV({color:0xf57b3c,roughness:.5}));eE.visible=!1;let e_=new t.C9,eT=new t.aV({color:0xd8b963,roughness:.32,metalness:.18}),eA=new t.kE(new t.Gu(1,12,7),eT);eA.scale.set(.12,.165,.39),e_.add(eA);let eF=new t.kE(new t.e0(.1,.28,4).rotateX(-Math.PI/2),eT);eF.position.z=.33,e_.add(eF),e_.visible=!1,e.add(eP,eE,e_);let eI=(e,t)=>(0,C.O)(e.j.hull/(P.S[t].hull+100*e.j.ship.tiers[0])),eN=new WeakMap,eR=(s,o,r,n,l=!1,c=1,h=!1,u=l)=>{let d=H++,f=o.index??d,m=s.time,p=n<3?"canoe":3===n?"launch":"caravel",g="caravel"===p&&(!l||i)?"caravel-lod":p,x=u?a.refit[g]:void 0,v=x?g+"-refit":g,w=M.get(v)??M.set(v,[]).get(v),b=z.get(v)??0;z.set(v,b+1);let S=w[b];if(!S){if((S=(x??a.models[g]).clone()).name=p,w[b]=S,e.add(S),x){var k;let e,a;k=S,e={time:{value:0},load:{value:.48},sheet:{value:0},own:{value:0},tear:{value:0},furl:{value:0}},a=[],ek.set(k,e),eN.set(k,a),k.traverse(i=>{let s=/^Cannon_(Port|Starboard)_(\d)/.exec(i.name);if(s&&a.push({node:i,x:i.position.x,i:6*("Port"!==s[1])+ +s[2]}),!(i instanceof t.kE)||!i.name.startsWith("Sail_"))return;let o="x"!==i.userData.sailAxis,r=i.material.clone();r.onBeforeCompile=t=>{t.uniforms.sailTime=e.time,t.uniforms.sailLoad=e.load,t.uniforms.sailSheet=e.sheet,t.uniforms.sailTear=e.tear,t.uniforms.sailFurl=e.furl,t.vertexShader="uniform float sailTime; uniform float sailLoad; uniform float sailSheet; uniform float sailFurl; attribute vec3 _furl;\n"+t.vertexShader.replace("#include <begin_vertex>",`
          #include <begin_vertex>
          float hang=smoothstep(0.,.17,uv.y);
          float belly=sin(uv.x*3.1415926)*sin(uv.y*3.1415926);
          float gust=sin(sailTime*1.65+position.y*.54+position.x*.37);
          float flutter=sin(sailTime*7.1-position.y*2.7+position.x*4.1);
          float loose=gust*.085+flutter*.035*(1.-sailLoad*.6);
          ${o?"transformed.z+=hang*(sailSheet*position.x*.12-belly*(sailLoad-.4)*.55+loose);":"float side=clamp(sailSheet*4.,-1.,1.); transformed.x=position.x*side+hang*(side*belly*(sailLoad-.4)*.4+loose);"}
          transformed=mix(transformed,_furl+(position-_furl)*.08-vec3(0.,.1+.07*abs(sin(uv.x*15.7)),0.),sailFurl);
        `),t.fragmentShader="uniform float sailTear;\n"+t.fragmentShader.replace("#include <map_fragment>",`
          #include <map_fragment>
          float slit=abs(sin(vMapUv.x*24.+sin(vMapUv.y*19.)*.35));
          float zone=sin(vMapUv.y*13.+vMapUv.x*5.)*cos(vMapUv.x*17.);
          if(sailTear>.02&&zone>.62-.5*sailTear&&slit<.03+.2*sailTear) discard;
        `)},r.customProgramCacheKey=()=>"tideborn-linen-2"+o,i.material=r})}else if("caravel"===p){let e={time:{value:0},load:{value:.48},sheet:{value:0},own:{value:0},tear:{value:0},furl:{value:0}};ek.set(S,e),S.traverse(a=>{if(!(a instanceof t.kE)||Array.isArray(a.material))return;let s=a.material,o=new t.aV({map:s.map,normalMap:s.normalMap,normalScale:new t.wq(.88,.88),roughnessMap:s.roughnessMap,metalnessMap:s.metalnessMap,vertexColors:!0,roughness:1,metalness:1,envMapIntensity:.95,side:t.Vs});o.onBeforeCompile=t=>{i||(0,y.wetTimber)(t),t.uniforms.sailTime=e.time,t.uniforms.sailLoad=e.load,t.uniforms.sailSheet=e.sheet,t.uniforms.ownShip=e.own,t.uniforms.sailTear=e.tear,t.uniforms.sailFurl=e.furl,t.vertexShader="uniform float sailTime; uniform float sailLoad; uniform float sailSheet; uniform float sailFurl; varying vec3 sailPoint;\n"+t.vertexShader.replace("#include <begin_vertex>",`
              #include <begin_vertex>
              sailPoint = position;
              float high=smoothstep(4.75,8.5,position.y);
              float edge=smoothstep(.40,2.0,abs(position.x));
              float fold=sin(position.x*2.8+position.y*.56-sailTime*3.1);
              float gust=sin(sailTime*1.7-position.y*.25+position.x*.65);
              transformed.z+=high*edge*(sailSheet*position.x*.24+sailLoad*.60+.17*gust+.09*fold*(1.-sailLoad));
              transformed.x+=high*edge*.061*sin(sailTime*4.+position.y*.58);
              // an unmanned ship lies with the canvas brailed up against the masts
              transformed.x=mix(transformed.x,sign(position.x)*(.4+(abs(position.x)-.4)*.16),high*edge*sailFurl*step(.4,abs(position.x)));
            `),t.fragmentShader="varying vec3 sailPoint; uniform float ownShip; uniform float sailTear;\n"+t.fragmentShader.replace("#include <color_fragment>",`
              #include <color_fragment>
              float upper=smoothstep(4.25,6.15,sailPoint.y);
              // below 65% hull the canvas splits: jagged diagonal slits that gape wider as the hull goes, in patches across every sail (not the masts)
              float jag=sin(sailPoint.y*7.3+sailPoint.x*2.1)*.09+sin(sailPoint.y*17.+sailPoint.x*5.)*.04+sin(sailPoint.y*41.+sailPoint.x*13.)*.02;
              float slit=abs(sin((sailPoint.x+jag)*2.4+sailPoint.y*.5+1.3));
              float zone=sin(sailPoint.y*1.3+sailPoint.x*.8+2.)*sin(sailPoint.y*.7-sailPoint.x*1.1+.6);
              if(upper>.5&&abs(sailPoint.x)>.45&&sailTear>.02&&zone>.2-.55*sailTear&&slit<.03+.34*sailTear) discard;
              float grain=.87+.15*sin(sailPoint.z*2.1+sin(sailPoint.x*8.)*3.0+sailPoint.y*45.0);
              float seam=1.-.13*pow(abs(sin(sailPoint.y*10.7+sailPoint.x*.15)),18.);
              float weave=.96+.055*sin(sailPoint.x*83.)*sin(sailPoint.y*123.);
              float red=smoothstep(.10,.36,diffuseColor.r-diffuseColor.g);
              vec3 oldCanvas=diffuseColor.rgb * vec3(.70,.71,.61)*weave;
              vec3 linen=mix(oldCanvas,vec3(.074,.126,.115)*max(.6,diffuseColor.r*2.2),red*.84*ownShip);
              diffuseColor.rgb=mix(diffuseColor.rgb*vec3(.72,.61,.52)*grain,linen,upper)*seam;
            `)},o.customProgramCacheKey=()=>"tideborn-cloth-6",a.material=o})}}S.visible=!0;let D=s.hull(o,r,n>=4),P=ek.get(S),E=(l?-Math.sin(s.marine.wind.relative)*s.marine.canvas*.087+.032*s.marine.rudder+s.marine.recoil:.026*Math.sin(1.22*m+f))+(c<.65?(.65-c)*.25:0);P&&(P.tear.value=(0,C.O)((.65-c)/.65),P.furl.value=+!!h,P.time.value=m+.4*f,P.load.value=l?s.marine.canvas:.7,P.sheet.value=l?Math.sign(s.marine.wind.relative)*s.marine.trim:.43,P.own.value=+!!l);let _=eN.get(S);if(_)for(let e of _)e.node.position.x=e.x-Math.sign(e.x)*(l?(0,F.s)(m-s.marine.fired[e.i]):0);return S.position.set(o.x,D.level,o.z),S.scale.setScalar(5===n?1.26:2===n?1.35:1===n?1.09:1),S.rotation.set(-D.pitch,-r,D.roll+E,"YXZ"),S},eU=new WeakMap,eB=(e,t,a,i=0)=>{let s=eU.get(e);s||eU.set(e,s={paddle:e.getObjectByName("Paddle"),oarL:e.getObjectByName("OarL"),oarR:e.getObjectByName("OarR"),tiller:e.getObjectByName("Tiller")});let o=Math.sin(t)*(0,C.O)(a),r=1-.7*Math.max(0,Math.cos(t))*(0,C.O)(a);s.paddle&&s.paddle.rotation.set(.55*o,0,-.31*r),s.oarR&&s.oarR.rotation.set(0,.45*o,-.37*r),s.oarL&&s.oarL.rotation.set(0,-(.45*o),.37*r),s.tiller&&(s.tiller.rotation.y=(0,C.O)(.3*i,-.3,.3))},eO=(e,a,i,r,n,l=!1,c)=>{"ReefGuardian"===e&&(e="ReefTurtle");let h="Macaw"===e||"Sunbird"===e||"MistHeron"===e,u="LaughingRay"===e||"Dreamray"===e||"ReefTurtle"===e,d="StormHerald"===e,f=Y(e,()=>{let a=new t.C9,i="ReefTurtle"===e?o("ReefTurtle"):s(e);if(a.add(i),h)for(let t of[-1,1]){let i=s(e+"Wing");i.position.y=.28,i.scale.x=t,a.add(i)}if(d)for(let e=0;e<34;e++){let i=new t.kE(new t.Gu(.55*(1-e/39),14,8),new t.aV({color:e%3?764079:0xb5edeb,emissive:1206392}));a.add(i)}return a},a,i+(u?.04:h?1.17:3.7*!!d),.71*Math.sin(.17*r+a.z),l?d?2.54:2:1);if(h)for(let e of(f.position.y+=.28*Math.sin(2*r),f.children.slice(1)))e.rotation.z=Math.sin(6.6*r)*e.scale.x*.52;if(u&&(f.rotation.z=.13*Math.sin(1.8*r),f.position.y+=.107*Math.sin(1.3*r)),d&&(f.children.slice(1).forEach((e,t)=>e.position.set(.17*t*Math.sin(.42*t),-.16*t+.13*Math.sin(2*r+.31*t),.19*t*Math.cos(.42*t))),f.rotation.y+=Math.PI),c&&!h&&!u&&!d&&!l&&n<10){let e=(0,C.c)(a,c),t=(0,C.O)((10-n)/3),i=(0,C.O)((4-n)/2);f.rotation.y=-(.71*Math.sin(.17*r+a.z)+(0,C.D)(.71*Math.sin(.17*r+a.z),e)*t),f.rotation.x=-.14*i,f.position.y+=.1*i*Math.abs(Math.sin(9*r))}return l&&ep(a,f.position.y+1.05,5.9+Math.sin(r),5111272,.6),f},eL=(e,t,a,r)=>{let n=t.time,l=t.j,c=e.y,h=(0,C.c)(e,l);if(!(a>76))switch(e.kind){case"guide":case"chief":(t.task?.speaker!==e.name||!t.goal||(0,C.I)(t.goal,e)>5)&&q(e,c,h,0,0,!1,e.n,r,n,{elite:"chief"===e.kind,small:"Liani"===e.name});break;case"fire":ep(e,c+.46,2.2+.58*Math.sin(7*n),0xff6323),ep(e,c+.51,.68+.15*Math.cos(16*n),0xffaf24);break;case"cache":case"flotilla":Y("cache",()=>o("CampCache"),e,c,.64);break;case"vessel":case"pier":t.sailing||l.moored||!(l.hull>0)||eR(t,(0,C.t)(e.site,(0,T.D)(l.ship.type),-11),0,l.ship.type,!1,eI(t,l.ship.type),!1,!0);break;case"loot":if(a>(i?14:26))return;["guava","leaf","yuca"].includes(e.name)?Y("flowers",()=>s("Flowers"),e,c,-e.z,.81):Y("vase",()=>s("Vessel"),e,c,-e.z,.54),(a<8||t.combat.vision>0)&&ep(e,c+.73,.58+.19*Math.cos(4*n+e.x),0xffdc7e);break;case"animal":t.task?.statue!==e.name&&a<(i?29:74)&&eO(e.name,e,Math.max(-.22,c),n,a,!1,v);break;case"song":case"relic":case"inscription":case"echo":Y("glyph",()=>s("SunRelief"),e,c+1,.46*n,.38),ep(e,c+1,1.6,0xffd363);break;case"outpost":Y("watchFlag",()=>s("Banner"),e,c,.31,1.6),!t.inBattle&&a<60&&q((0,C.S)(e,h,2.18),c,h,0,0,!0,1,r,n);break;case"bounty":t.inBattle||eR(t,e,1.8,4)}},eV=(e,t)=>{let a=(0,C.O)((t-e.t0)/.35),i=e.o,r=(i.y??(0,C.v)(i))+.4*a,n=1-a*a;if(!(a>=1))if("task"===i.kind){Y("basket",()=>s("Vessel"),i,r,0,.69*n);for(let e=0;e<7;e++)Y("fruit",()=>eH.clone(),(0,C.S)(i,1.31*e,.135*(1-a)),r+.593+.5*a,e,.88*n)}else"loot"===i.kind?["guava","leaf","yuca"].includes(i.name??"")?Y("flowers",()=>s("Flowers"),i,r,-i.z,.81*n):Y("vase",()=>s("Vessel"),i,r,-i.z,.54*n):"flotilla"===i.kind?Y("cache",()=>o("CampCache"),i,r,.64,+n):Y("glyph",()=>s("SunRelief"),i,r+1,.46*t,.38*n)},eW=(e,t,a)=>{let i=Math.sin(a)*Math.cos(-t.yaw)+Math.cos(a)*Math.sin(-t.yaw),s=-Math.sin(a)*Math.sin(-t.yaw)+Math.cos(a)*Math.cos(-t.yaw),o=e.floor(t),r=Math.max(o,e.floor({x:t.x+.9*i,z:t.z+.9*s}),e.floor({x:t.x-.9*i,z:t.z-.9*s}));return Math.max((o+r)/2,-.72)},ej=(0,C.r)(492),eG=Array.from({length:34},(e,t)=>({offset:11*ej(),side:t%2?1:-1,u:3.2+28*ej(),v:10+45*ej(),pace:.5*ej()+.09,ax:0,az:0,fade:0,x:0,z:0,seen:!1,yaw:0,speed:0})),eH=new t.kE(new t.Gu(.116,12,8),new t.p$({color:0xf75926})),eq=0,eY,e$,eZ=-1;return(e,a,o)=>{let r,h,d,y=e.j,k=e.time,P=e.combat,T=e.swimming,B=e.sailing;W=j=H=0,v=y,(y.equipped!==eY||y.gearVersion!==e$||y.weapon!==eZ)&&(eY=y.equipped,e$=y.gearVersion,eZ=y.weapon,(0,_.attachGear)(n,y.equipped??{},y.weapon)),e.paused&&(x+=a),z.clear(),U.clear(),u.root.visible=!1;let G=e.goal,$=e.task;n.root.visible=!e.first;let Z=(0,C.O)((k-e.slideT0)/e.slideDur),X=e.slideFrom&&Z<1?1-(1-Z)*(1-Z):1;if(n.root.position.set(e.slideFrom?(0,C.y)(e.slideFrom.x,y.x,X):y.x,e.y+(X<1?e.slideArc*Math.sin(Z*Math.PI)+e.slideDrop*(1-Z*Z):0),e.slideFrom?(0,C.y)(e.slideFrom.z,y.z,X):y.z),eq=e.first?-e.facing:eq+(0,C.D)(eq,-e.facing)*(0,C.O)(18*a),n.root.rotation.y=eq,!T&&!e.below&&!B&&!e.glide){let e=(0,C.v)(y),t=.11*Math.cos(eq),a=-(.11*Math.sin(eq));n.slope(((0,C.v)({x:y.x+.18,z:y.z})-e)/.18,((0,C.v)({x:y.x,z:y.z+.18})-e)/.18,(0,C.v)({x:y.x-t,z:y.z-a})-e,(0,C.v)({x:y.x+t,z:y.z+a})-e)}let K=B&&y.aboard>=4,J=e.marine.hook,ee=(0,C.O)((k-e.reachT0)/.45);n.pose(a,k,K?0:e.speed,P.strike,{vy:e.vy,dead:e.dying>0?(0,C.O)((.9-e.dying)/.66):0,fall:e.dyingFall,climbRate:e.climb&&y.stamina>.16?3.8:0,hang:e.climb&&y.stamina<=.16,reach:ee<1&&!B?ee:0,reachYaw:e.reachAt?-(0,C.O)((0,C.D)(e.facing,(0,C.c)(y,e.reachAt)),-1,1):0,steer:e.marine.rudder,cast:J&&B?"waiting"===J.phase?(0,C.O)(J.age/.6):1:0,bite:!!J&&"hooked"===J.phase&&J.age<.5,reel:J&&"hooked"===J.phase?J.tension:0,swim:T,submerged:e.diving,diveVelocity:e.vy,glideBank:e.glideBank,jump:Math.min(1,3*e.air),boat:B&&y.aboard<4,rowing:Math.sin(3.22*k)*(0,C.O)(e.speed/4),flash:P.flash,brace:P.guard,shield:P.shield>0,roll:P.dodge,climb:e.climb,sneak:e.crouch,charge:P.pending?P.pending.heavy?.36:.16:P.charge,combo:P.combo,zone:P.pending?.zone??P.strikeZone,guardZone:P.guardZone,hitZone:P.hitZone??void 0,...(d=(h=(r=P.nearest)&&14>(0,C.I)(y,r)?r:void 0)?(0,C.D)(e.facing,(0,C.c)(y,h)):0,{lookYaw:-(0,C.O)(d,-.95,.95)*(0,C.O)((2.6-Math.abs(d))/.9),lookPitch:h&&8>(0,C.I)(y,h)?.05:0}),fatigue:"Story"===y.settings.difficulty||e.swimming||e.sailing?0:(0,C.O)((.4-y.stamina/(0,D.i)(y))/.4),blockFx:P.blockFx,glide:e.glide,inBattle:e.inBattle,parry:P.parryFlash,wind:e.swell}),l.visible=(g=(0,C.O)(g+(T?-a:a)/.2))>.01,l.scale.set(.856*g,.86*g,.96*g);let et=.7+.35*e.swell;l.rotation.set(.62*n.inertiaPitch+.055*Math.sin(1.8*k)*et,.18*n.inertiaRoll,.48*n.inertiaRoll+.032*Math.sin(3.6*k)*et),c.rotation.set(.85*n.inertiaPitch+.036*Math.cos(4.3*k)*et,.32*n.inertiaRoll+.045*Math.sin(3.13*k),.72*n.inertiaRoll+.042*Math.sin(2.2*k)*et);let ei=T||B||e.climb||1===y.weapon&&!e.inBattle&&P.charge<=0&&P.strike<=0;(p=(0,C.O)(p+(ei?-a:a)/.25))<1&&n.root.updateMatrixWorld(!0);for(let e=0;e<7;e++){let t=f[e];if(t.visible=e===y.weapon,t.visible)if(p>=1)t.position.set(0,0,0),t.quaternion.identity(),t.scale.set(1,1,1);else{let e=1-p*p*(3-2*p);ec.copy(t.parent.matrixWorld).invert().multiply(m.matrixWorld).decompose(eh,eu,ed),t.position.copy(eh).multiplyScalar(e),t.quaternion.identity().slerp(eu,e),t.scale.set(1,1,1).lerp(ed,e)}}if(B){let t=eR(e,y,e.boatYaw,y.aboard,!0,eI(e,y.aboard));eB(t,3.22*k,e.speed/4,e.marine.rudder),n.root.rotation.z=t.rotation.z,o[3].set(y.x,y.z,e.boatYaw,y.aboard>=4?-(e.speed+.1):e.speed)}else n.root.rotation.z=0,o[3].set(3e3,3e3,0,0);for(let e=0;e<3;e++)o[e].set(3e3,3e3,0,0);let es=y.moored;es&&!B&&!e.below&&400>(0,C.I)(y,es)&&eR(e,es,es.yaw,es.type,!1,eI(e,es.type),!0,!0),e.drowning?n.root.rotation.x=-.46:n.root.rotation.x=B?-e.hull(y,e.boatYaw,y.aboard>=4).pitch:0;let eo=J??e.marine.drop,er=!J&&e.marine.drop,en=er&&"landed"===er.kind;if(eP.visible=!!eo&&B,eE.visible=eP.visible&&!en,e_.visible=eP.visible&&!!en,eo&&B){let a=(0,C.S)(y,e.boatYaw+.5*Math.PI,y.aboard>=4?3.65:.7),i=.79*eo.progress,s={x:t.rB.lerp(eo.float.x,a.x,i),z:t.rB.lerp(eo.float.z,a.z,i)},o=J?.phase==="hooked",r=e.surface(s)+.105+(o?.12*Math.sin(7*k):0),n=J?J.tension:0,l=1;if(er){let i=(0,C.O)(er.age/F.m[er.kind]);if(en){let o=i*i*(3-2*i),l=r,c=e.y+.62;s.x=t.rB.lerp(s.x,a.x,o),s.z=t.rB.lerp(s.z,a.z,o),r=t.rB.lerp(l,c,o)+1.5*Math.sin(Math.PI*i),e_.position.set(s.x,r,s.z),e_.rotation.set(.5*Math.sin(17*i)*(1-i),Math.atan2(a.x-eo.float.x,a.z-eo.float.z)+Math.PI,.7*Math.cos(14*i)*(1-i),"YXZ"),n=.9}else r-=.08*i,l=1-i}eP.material.opacity=.72*l,eE.position.set(s.x,r,s.z);for(let i=0;i<eD.count;i++){let o=i/(eD.count-1),l=Math.sin(Math.PI*o)*(.8-.7*n);eD.setXYZ(i,t.rB.lerp(a.x,s.x,o),t.rB.lerp(e.y+.41,r,o)-l,t.rB.lerp(a.z,s.z,o))}eD.needsUpdate=!0}let el=(0,C.a)(y);if(!e.below&&!e.drowning){if(el.id<8){let t=(0,C.t)(el.id,0,22);if(223>(0,C.I)(y,t)){e.traffic.update(y,el.id,k);let t=0;for(let s of e.traffic.vessels){if(i&&(0,C.I)(y,s)>78&&s.type<3)continue;let r=eR(e,s,s.yaw,s.type),n=3.2*k+.4+1.7*s.index;eB(r,n,s.speed/4),s.type>=4&&t<3&&o[t++].set(s.x,s.z,s.yaw,s.speed),s.type<=2&&(0,C.I)(y,s)<(i?42:72)&&q(s,e.surface(s)+.29,s.yaw,s.speed,0,!1,s.index,a,k,{rowing:!0,rowPhase:n})}for(let t=0;t<(0===el.id?i?12:27:9*(6!==el.id));t++){let s=eG[t],o=19+11*Math.sin(s.offset+.134*k),r=s.offset+k*s.pace,n=(0,C.t)(el.id,s.side*(s.u+1.66*Math.cos(r)),t%2?o:s.v),l=(0,C.S)(n,(0,C.c)(y,n),1.7*(0,C.O)((2.6-(0,C.I)(n,y))/1.3)),c=1-Math.exp(-a*(2.4>(0,C.I)({x:n.x+s.ax,z:n.z+s.az},y)?18:7));s.ax+=(l.x-n.x-s.ax)*c,s.az+=(l.z-n.z-s.az)*c;let h={x:n.x+s.ax,z:n.z+s.az},u=(0,C.I)(h,y)>(i?26:61)||e.barriers.some(e=>Math.abs(h.x-e.x)<e.r&&Math.abs(h.z-e.z)<e.r);if(s.fade=(0,C.O)(s.fade+(u?-a:a)/.3),s.fade<=0){s.seen=!1;continue}if(s.seen){let e=Math.hypot(h.x-s.x,h.z-s.z)/Math.max(a,.001);s.speed+=(Math.min(e,2.4)-s.speed)*(1-Math.exp(-(10*a))),e>.05&&(s.yaw+=(0,C.D)(s.yaw,(0,C.c)({x:s.x,z:s.z},h))*(0,C.O)(8*a))}else s.seen=!0,s.speed=0,s.yaw=1.32*Math.sin(r)+s.offset;s.x=h.x,s.z=h.z,q(h,(0,C.v)(h),s.yaw,s.speed,0,7===el.id&&!(0,D.a)(y,"liani_free"),t,a,k,{fade:s.fade})}}}if(!T&&!B&&((0,D.a)(y,"council_called")&&!(0,D.a)(y,"sairo_gone")||(0,D.a)(y,"sairo_ally")&&!(0,D.a)(y,"sairo_dead"))){let t=(0,C.S)(y,e.facing+2.45,2.9);q(t,Math.max((0,C.v)(t),-.71),e.facing,e.speed,0,!1,4,a,k,{elite:!0})}if(B&&$?.kind==="race"){let t=(0,A.u)(k-e.raceTime);.2>(0,C.v)(t)&&(eR(e,t,t.yaw,0),q(t,e.surface(t)+.29,t.yaw,t.speed,0,!1,2,a,k,{rowing:!0}))}}for(let t of e.points)eL(t,e,(0,C.I)(t,y),a);for(let t of e.collected)eV(t,k);if($&&G&&e.questPresent&&(0,C.I)(y,G)<("race"===$.kind?109:73)){let i=e.drowning?-3.66:"dive"===$.kind?-2.8:Math.max(-.11,e.floor(G)),o=(0,C.c)(G,y);if("Elder Iri"===$.speaker||"Araya"===$.speaker)u.root.visible=!0,u.root.position.set(G.x,i,G.z),u.root.rotation.y=-o,u.pose(a,k+x,0,0,{talking:e.paused&&e.talking});else if($.speaker){let t=/Ibarra|Vela|Valderrama/.test($.speaker);q(G,i,o,0,0,t,E.i[y.mission]?.site??0,a,k+x,{elite:!0,boss:t,small:"Liani"===$.speaker,talking:e.paused&&e.talking,weapon:t?0:-1})}if("collect"===$.kind)for(let e=y.done;e<$.points.length;e++){let t=$.points[e],a=(0,C.v)(t);Y("basket",()=>s("Vessel"),t,a,0,.69);for(let e=0;e<7;e++)Y("fruit",()=>eH.clone(),(0,C.S)(t,1.31*e,.135),a+.593+.155*(5===e),e,.88);ep(t,a+.84,.68+.12*Math.sin(4*k),0xffbc52)}if($.statue&&eO($.statue,G,i,k,1,!0),e.drowning&&(ep(G,i+1.35,4.65,4849651,.49),ep(G,i+.68,.73,0xf9ffd2,.82)),"race"===$.kind||"trail"===$.kind){let e="race"===$.kind,a=Y("race",()=>new t.kE(new t.fa(1,.027,6,50),new t.p$({color:8388595,transparent:!0,opacity:.95})),G,i+(e?.33:.75),o,e?5.34:1.7),s=$.points[y.done-1]??y;a.rotation.y=-(0,C.c)(G,s),a.rotation.z=.6*k,ep(G,i+1,e?9:2.2,4648442,.21)}("touch"===$.kind||"dive"===$.kind||"seal"===$.kind||"puzzle"===$.kind||"night"===$.kind)&&(Y("seal",()=>s("SunRelief"),G,i+1.23,o+Math.PI,.72),ep(G,i+1.31,2.58,"dive"===$.kind?3796707:0xfac862)),"board"===$.kind&&eR(e,G,.81,4)}for(let i of(eM=1/0,e.packs.idle.length?[...P.mobs,...e.packs.idle]:P.mobs)){if(!i.hp)continue;if(i.boat){eR(e,i,i.yaw,i.max>235?5:3);continue}let s=Math.max(e.floor(i),-.72),o=L.get(i);o||L.set(i,o={x:i.x,z:i.z,sx:0,sz:0,until:0,fall:0}),Math.hypot(i.x-o.x,i.z-o.z)>.15+2*i.speed*a&&(o.sx+=o.x-i.x,o.sz+=o.z-i.z),o.x=i.x,o.z=i.z;let r=Math.exp(-(22*a));o.sx*=r,o.sz*=r,V.x=i.x+o.sx,V.z=i.z+o.sz;let n=N.d[i.name],l=45>(0,C.I)(i,y),c=ey.get(i);c||ey.set(i,c={wind:0,dash:-1,action:0}),n?.kit?.worn?.includes("Drum")&&(eM=Math.min(eM,(0,C.I)(i,y)));let h=1.24;if(n?.creature){let e=(0,N.U)(i),t=i.wind>0?(0,C.O)(1-i.wind/(i.windMax||1)):-1,[o,r]=eS(V,s,i.yaw),u=ez(i,n,V,s,i.yaw,a,{speed:i.speed,wind01:t,dash01:e,heavy:i.heavy,hurt:i.hurt/.26,hitDir:(0,C.D)(i.yaw,(0,C.c)(i,y)),stun:Math.max(0,i.stun,i.staggered),dead01:-1,deadAge:-1,pitch:o,roll:r,dist:(0,C.I)(i,y),leap:n.leap??0},1/0);if(u&&l&&i.wind>0&&c.wind<=0&&S.sound.play(O[n.model].tell),u&&l&&e<0&&c.dash>=0&&S.sound.play(O[n.model].impact),c.wind=i.wind,c.dash=e,!u)continue;h=n.tellY??.7}else{let t=Math.max(i.staggered,i.stun>.9?i.stun:0);t>.05&&(o.until<=k&&(o.fall=(0,I.G)({yaw:i.yaw,knockDir:(0,C.c)(y,i),hitZone:i.hitZone})),o.until=Math.max(o.until,k+t));let r=Math.max(0,o.until-k);q(V,r>0?eW(e,i,o.fall):s,i.yaw,i.speed,i.action,!0,i.index,a,k,{weapon:ea(i.name,i.index,i.boss,"Cage Shade"===i.name),elite:!!n?.elite,crest:!!n?.elite,kit:n?.kit,aim:n?.kit?.aim?i.wind>0?(0,C.O)(1-i.wind/(i.windMax||1)):(0,C.O)(i.action):0,down:r,fall:o.fall,boss:i.boss,tint:i.tint,size:i.size,calm:e.packs.idle.includes(i),hurt:i.hurt,wind:i.wind,shade:"Cage Shade"===i.name,stun:i.staggered,heavy:i.heavy,zone:n?.kit?.aim?"thrust":i.zone,guardZone:i.guard??void 0,guarding:!!i.guard&&i.hp>0&&i.wind<=0&&i.stun<=0&&i.staggered<=0&&4.5>(0,C.I)(i,e.j),hitZone:i.hitZone,blockFx:i.blockFx}).root.rotation.z=0,n?.kit?.aim&&l&&i.action>c.action+.5&&S.sound.play(n.kit.muzzle?"report":"thunk"),c.action=i.action}i.rank&&em("rank-"+i.rank,ef[i.rank],e,i,Math.max(e.floor(i),-.72)+.06,.85*(i.size??1)*(n?.creature?1.25:1)),i.wind>0&&(ep(i,s+h,i.heavy?2.8:2,i.heavy?0xff2218:0xffbe42),Y("warning",()=>new t.kE(new t.qZ(.91,1,38,1,0,2*Math.PI),new t.p$({color:0xff7840,side:t.Vs,transparent:!0,opacity:.64,blending:t.tq,depthWrite:!1})),i,s+.059,0,(0,N.n)(i.name,i.heavy)).rotation.x=-Math.PI/2)}for(let a of P.hazards){let i=Math.max(e.floor(a),-.72)+.14;em("blast-rim",0xff5a30,e,a,i,a.r),Q(Y("blast-disc",()=>new t.kE(new t.x5(1,40),new t.p$({color:0xff6a3a,side:t.Vs,transparent:!0,opacity:.3,depthWrite:!1})),a,i,0,Math.max(.05,a.r*(0,C.O)(1-a.left/a.total))),e,a,a.r)}for(let[s,o]of(P.bodyCap=i?4:8,((e,a,i,s)=>{for(let o=0,r=a.bodies.length+e.wrecks.length;o<r;o++){let r=o<a.bodies.length?a.bodies[o]:e.wrecks[o-a.bodies.length];if(r.keep&&(0,C.I)(r,e.j)>350)continue;let n=s-r.t0,l=(0,C.O)((n-(0,I.I)(r))/(0,I.B)(r));if(r.boat){let a=eR(e,r,r.yaw,r.type??(r.max>235?5:3)),i=(0,C.O)(n/(r.keep?3:4)),o=i*i*(3-2*i),c=-(r.max>235?1.2:.95)*o-4*l;a.position.y+=c-.65*a.position.y*(r.keep?o:0),a.rotation.z+=1.1*(0,C.O)(n/2.2),a.rotation.x+=.16*o,n<4&&Math.floor(n/.6)!==r.spray&&(r.spray=Math.floor(n/.6),e.pulse("spray",3.2,(0,C.S)(r,r.yaw+2.1*r.spray,2.4),0xdff6ff));let h=1-Math.exp(-n/3);for(let a=0;a<8;a++){let i=r.keep?1:(0,C.O)((20-n)/2);if(i<=0)break;let o=2.4*a+r.index,l=2+h*(3+a%4*1.4);Y("plank",()=>new t.kE(new t.kG(.95,.07,.2),new t.aV({color:7162412,roughness:.9})),(0,C.S)(r,o,l),e.surface((0,C.S)(r,o,l))+.02*Math.sin(1.7*s+a),1.7*o,i).rotation.z=.12*Math.sin(1.3*s+a)}continue}let c=N.d[r.name];if(c?.creature){let t=Math.max(e.floor(r),-.72),[s,o]=eS(r,t,r.yaw),h=(0,C.I)(r,e.j);ez(r,c,r,t-.8*l,r.yaw,i,{speed:0,wind01:-1,dash01:-1,heavy:!1,hurt:Math.max(0,.26-n)/.26,hitDir:(0,C.D)(r.yaw,r.knockDir),stun:0,dead01:(0,C.O)(n/.6),deadAge:n,pitch:s,roll:o,dist:h,leap:0},a.bodyCap)&&!ey.has(r)&&(ey.set(r,{wind:0,dash:-1,action:0}),n<.5&&h<45&&S.sound.play(O[c.model].death));continue}let h=(0,I.G)(r),u=eW(e,r,h);q(r,u-.8*l,r.yaw,0,0,!0,r.index,i,s,{elite:!!c?.elite,crest:!!c?.elite,kit:c?.kit,boss:r.boss,shade:"Cage Shade"===r.name,weapon:ea(r.name,r.index,r.boss,"Cage Shade"===r.name),tint:r.tint,size:r.size,death:(0,C.O)(n/.66),fall:h,hurt:Math.max(0,.26-n),hitZone:r.hitZone})}})(e,P,a,k),S.sound.drum(e.paused?0:(0,C.O)((32-eM)/20)),eg))if(!ew.has(s)){o.root.visible=!1,eg.delete(s);let e=ex.get(o.meta.file);e?e.push(o):ex.set(o.meta.file,[o])}if(ew.clear(),(eb=eg.size?0:eb+a)>10&&ev.size&&(ex.forEach(e=>e.forEach(e=>e.dispose())),ex.clear(),ev.clear()),P.shield>0&&ep(y,e.y+1.2,4,0xffb537,.27),P.vision>0){let t=(0,D.B)(y);if(t){let a=Math.min(60,(0,C.I)(y,t));for(let i=1;i<a;i+=1.41){let a=(0,C.S)(y,(0,C.c)(y,t),i);ep(a,Math.max(.41,e.floor(a)+.24),.46+.14*Math.sin(2*k-i),7077883)}}}R.forEach((e,t)=>{for(let a=U.get(t)??0;a<e.length;a++)e[a].visible=!1}),M.forEach((e,t)=>{for(let a=z.get(t)??0;a<e.length;a++)e[a].visible=!1});for(let e=W;e<w.length;e++)w[e].root.visible=!1;for(let e=j;e<b.length;e++)b[e].root.visible=!1}}(this.scene,s,n);let tk=new Map;N.G.check=e=>{let t="ready";for(let a of(0,N.O)(e)){let e=G(a,s.compact);if("failed"===e)return"failed";if("loading"===e)t="loading";else if("ready"!==tk.get(a)&&(t="loading",!tk.has(a))){tk.set(a,"loading");let t=new X(e);this.gl.compileAsync(t.root,this.eye,this.scene).catch(()=>void 0).finally(()=>tk.set(a,"ready"))}}return t},this._cw=this.canvas.clientWidth||innerWidth,this._ch=this.canvas.clientHeight||innerHeight,"u">typeof ResizeObserver&&(this._ro=new ResizeObserver(e=>{let t=e[0]?.contentRect;t&&(this._cw=Math.round(t.width),this._ch=Math.round(t.height))}),this._ro.observe(i)),this.t=this.sim.time,this.resize(),this.updateScene(0),r.progress(.93),this.renderFrame(),this.display();let tC={signal:this.cancel.signal};this._autoPause&&(window.addEventListener("blur",()=>{this.sim.paused||this.pause("pause")},tC),document.addEventListener("visibilitychange",()=>{S.sound.focus(document.hidden),document.hidden&&!this.sim.paused&&this.pause("pause")},tC)),window.addEventListener("pagehide",()=>this.sim.store(),tC),i.addEventListener("webglcontextlost",e=>{e.preventDefault(),this.destroyed||(this.sim.paused=!0,this.sim.store(),r.lost())},tC),this.id=requestAnimationFrame(this.tick)}setupComposer(e,a,i,s){if(!s){this.composer?.dispose(),this.composer=null,this.bloomPass=null,this.atmoPass=null,this.fxaaPass=null;return}let o=2*("Cinematic"===this.quality);if(this.composer&&this.composerSamples!==o&&(this.composer.dispose(),this.composer=null),!this.composer){this.composerSamples=o;let s=new t.qL(Math.max(1,Math.floor(e*i)),Math.max(1,Math.floor(a*i)),{type:t.HN,samples:o});this.composer=new f(this.gl,s),this.composer.addPass(new m(this.scene,this.eye)),this.composer.addPass(new h(eJ)),this.bloomPass=new g(new t.wq(Math.max(1,Math.floor(.5*e)),Math.max(1,Math.floor(.5*a))),.24,.52,.96),this.composer.addPass(this.bloomPass),this.atmoPass=new h(e0),this.composer.addPass(this.atmoPass),this.composer.addPass(new w),this.fxaaPass=new h(x),this.fxaaPass.enabled=0===o,this.composer.addPass(this.fxaaPass)}this.composer.setPixelRatio(i),this.composer.setSize(e,a),this.bloomPass&&(this.bloomPass.setSize(Math.max(1,Math.floor(e*i*.5)),Math.max(1,Math.floor(a*i*.5))),this.bloomPass.strength="Cinematic"===this.quality?.28:.2,this.bloomPass.radius="Cinematic"===this.quality?.56:.45,this.bloomPass.threshold=.95),this.fxaaPass.uniforms.resolution.value.set(1/Math.max(1,e*i),1/Math.max(1,a*i))}renderFrame(){let e=performance.now();this.terrain.reflect(this.gl,this.scene,this.eye,!!this.composer&&this.terrain.sky.visible),this.composer?this.composer.render():this.gl.render(this.scene,this.eye),this._lastFrameMs=performance.now()-e}stats(){let e=this.gl.info;return{calls:e.render.calls,triangles:e.render.triangles,geometries:e.memory.geometries,textures:e.memory.textures,programs:e.programs?.length??0,fps:this.fps,frameMs:+this._lastFrameMs.toFixed(2)}}updateIBL(e,t,a,i,s){let o=`${Math.round(5*e)}_${+!!t}_${+!!a}_${+!!i}_${+!!s}_${Math.round(3*this.sunDir.value.x)}`;if(o===this.lastEnvKey)return;this.lastEnvKey=o;let r=this.envRig.uniforms;if(i)r.uTop.value.setHex(2054748),r.uHorizon.value.setHex(3043438),r.uGround.value.setHex(3812642),r.uSunCol.value.setHex(8058084),r.uSunPow.value=1.6;else if(s)r.uTop.value.setHex(4966596),r.uHorizon.value.setHex(1598320),r.uGround.value.setHex(799805),r.uSunCol.value.setHex(0x98f2ff),r.uSunPow.value=2.2;else if(a)r.uTop.value.setHex(3819860),r.uHorizon.value.setHex(7241609),r.uGround.value.setHex(2242620),r.uSunCol.value.setHex(0xc8d8e4),r.uSunPow.value=.9;else{let a=1-e;r.uTop.value.setHex(t?3891102:2518466).lerp(this._tmpCol.setHex(595499),a),r.uHorizon.value.setHex(t?0xf5be88:0xd3eaf4).lerp(this._tmpCol.setHex(1782346),a),r.uGround.value.setHex(t?3824724:2911854).lerp(this._tmpCol.setHex(794150),a),r.uSunCol.value.setHex(t?0xffb366:0xffe8c4).lerp(this._tmpCol.setHex(8304383),a),r.uSunPow.value=(0,C.y)(1.4,t?6:4.8,e)}r.uSunDir.value.set(this.sunDir.value.x,Math.max(.15,this.sunDir.value.y),this.sunDir.value.z).normalize();let n=this.pmrem.fromScene(this.envRig.envScene,.035);this.envRT?.dispose(),this.envRT=n,this.scene.environment=n.texture}pause(e){this.sim.paused||(this.sim.store(),this.sim.menu({type:e}))}resume(){this.sim.paused=!1,this.sim.input.reset(),this.sim.refresh(),this.sim.persist(),this.previous=0,this.lastUI=-1,this.windowAt=performance.now(),this.ticks=0,this.locked=!1,S.sound.situation(!0)}resize(){this.w=this._cw||this.canvas.clientWidth||innerWidth,this.h=this._ch||this.canvas.clientHeight||innerHeight,this.quality=this.sim.settings.quality,this.sim.packs.light=this.data.compact||"Performance"===this.quality,this.eye.aspect=this.w/this.h,this.eye.updateProjectionMatrix();let e="Cinematic"===this.quality,t="Performance"===this.quality,a=(this.low?Math.min(1.15,Math.sqrt((e?146e4:t?235e3:this.idle?76e4:302500)/(this.w*this.h))):Math.min(devicePixelRatio,e?2.1:t?1:1.5,Math.sqrt((e?72e5:t?94e4:246e4)/(this.w*this.h))))*(this.low&&this.idle?1:this.adaptive);this.gl.setPixelRatio(a),this.gl.setSize(this.w,this.h,!1),this.gl.shadowMap.enabled=!t,this.gl.shadowMap.autoUpdate=!this.low,this.gl.shadowMap.needsUpdate=!0,this.setupComposer(this.w,this.h,a,!this.low&&!t)}buildTrialCourt(e){let a=this.low||"Performance"===this.sim.settings.quality;this.courtFx=function(e,a,i,s,o){let r=new t.C9;r.name="SparringCourt",e.add(r);let n=new t.kE(function(e){let a=[],i=[],s=[],o=[],r=(0,C.v)(e)+.087;a.push(e.x,r,e.z),i.push(e.x/7.2,e.z/7.2),o.push(.94,.92,.88);for(let t=1;t<=46;t++){let s=t/46*14.4,r=46===t;for(let n=0;n<128;n++){let l=n/128*Math.PI*2,c={x:e.x+Math.cos(l)*s,z:e.z+Math.sin(l)*s},h=r?.04:.087;a.push(c.x,(0,C.v)(c)+h,c.z),i.push(c.x/7.2,c.z/7.2);let u=(0,C.O)(1-.16*(t/46)**3+.05*(.5+.5*Math.sin(12.9898*n+78.233*t)));o.push(u,.985*u,.955*u)}}let n=(e,t)=>1+(e-1)*128+t%128;for(let e=0;e<128;e++)s.push(0,1+(e+1)%128,1+e);for(let e=1;e<46;e++)for(let t=0;t<128;t++){let a=n(e,t),i=n(e,t+1),o=n(e+1,t),r=n(e+1,t+1);s.push(a,r,o,a,i,r)}let l=new t.ld;return l.setAttribute("position",new t.ki(a,3)),l.setAttribute("uv",new t.ki(i,2)),l.setAttribute("color",new t.ki(o,3)),l.setIndex(s),l.computeVertexNormals(),l}(a),new t.aV({map:ej(i["court-albedo"],1,1),normalMap:ej(i["court-normal"],1,1),normalScale:new t.wq(1.35,1.35),roughnessMap:ej(i["court-rough"],1,1),aoMap:ej(i["court-ao"],1,1),aoMapIntensity:.9,color:0xd9ceba,roughness:.74,metalness:.03,vertexColors:!0,envMapIntensity:.95}));n.name="CourtPaving",n.receiveShadow=!0,r.add(n);let l=new t.Ox({color:8213032,metalness:.92,roughness:.44,envMapIntensity:1.15,normalMap:ej(i["detail-normal"],9,9),normalScale:new t.wq(.5,.5),polygonOffset:!0,polygonOffsetFactor:-1,polygonOffsetUnits:-1}),c=new t.Ox({color:0xffc368,metalness:1,roughness:.31,emissive:5057545,emissiveIntensity:.3,envMapIntensity:1.4,polygonOffset:!0,polygonOffsetFactor:-2,polygonOffsetUnits:-2});for(let[e,i,s,o]of[[3.18,3.42,.012,l],[1.12,1.26,.014,c],[.3,.4,.016,c]]){let n=new t.kE(function(e,a,i,s,o=96){let r=new t.qZ(a,i,o,1).rotateX(-Math.PI/2),n=r.getAttribute("position");for(let t=0;t<n.count;t++){let a={x:e.x+n.getX(t),z:e.z+n.getZ(t)};n.setXYZ(t,a.x,(0,C.v)(a)+.087+s,a.z)}return n.needsUpdate=!0,r.computeVertexNormals(),r}(a,e,i,s),o);n.receiveShadow=!0,r.add(n)}let h=new t.kG(.085,.03,1.86),u=new t.YJ(h,c,12),d=new t.t;for(let e=0;e<12;e++){let t=e/12*Math.PI*2,i=(0,C.S)(a,t,2.16);d.position.set(i.x,(0,C.v)(i)+.087+.01,i.z),d.rotation.set(0,Math.PI-t,0),d.scale.set(e%2?.78:1,1,1),d.updateMatrix(),u.setMatrixAt(e,d.matrix)}u.receiveShadow=!0,r.add(u);let f=eG(i),m=o?28:46,p=new t.YJ(new t.kG(1,1,1),f.CourtStone,m),g=new t.Es;for(let e=0;e<m;e++){let t=e/m*Math.PI*2+.03,i=.15*Math.sin(2.3*e),s=(0,C.S)(a,t,14.4+.22+i);d.position.set(s.x,(0,C.v)(s)+.13+.035*Math.sin(1.7*e),s.z),d.rotation.set(.04*Math.sin(3.1*e),Math.PI-t+.06*Math.cos(5.2*e),.05*Math.cos(2.6*e)),d.scale.set(1.28+.2*Math.abs(Math.sin(2.9*e)),.3+.14*Math.abs(Math.cos(1.3*e)),.66),d.updateMatrix(),p.setMatrixAt(e,d.matrix);let o=.78+.24*Math.abs(Math.sin(4.7*e+.6));p.setColorAt(e,g.setRGB(o,.99*o,.96*o))}p.name="CourtKerb",p.castShadow=!0,p.receiveShadow=!0,p.instanceColor&&(p.instanceColor.needsUpdate=!0),r.add(p);let x=eH(s.brazier,i),v=eH(s.stele,i),w=o?4:8,b=[],M=[],z=[],S=[],k=[];for(let e=0;e<w;e++){let i=e/w*Math.PI*2+.62,s=(0,C.S)(a,i,14.4-.95),n=x.clone(!0),l=1.16+.05*Math.sin(2.1*e);n.scale.setScalar(l),eq(n,s,-i+Math.PI+.12*Math.sin(3.7*e),.03),r.add(n);let c=n.getObjectByName("CourtFlame");if(c&&b.push({mesh:c,phase:1.37*e,base:c.position.clone(),fire:e}),M.push({x:s.x,y:(0,C.v)(s)+2.05*l,z:s.z,scale:l,out:0}),k.push({x:s.x,z:s.z,r:.5*l,h:99}),e%(w/(o?1:2))==0&&z.length<(o?1:2)){let a=new t.SN(0xff7a35,16,16,2);a.position.set(s.x,(0,C.v)(s)+2.32*l,s.z),r.add(a),z.push(a),S.push(e)}}for(let e=0;e<4;e++){let t=Math.PI/4+e/4*Math.PI*2,i=(0,C.S)(a,t,16.25),s=v.clone(!0);s.scale.setScalar(.96+.07*Math.sin(2.4*e+.3));let o=Math.atan2(a.x-i.x,a.z-i.z);eq(s,i,o+.1*Math.sin(4.1*e),.02),r.add(s)}let D=o?6:12,P=M.length*D,E=new Float32Array(3*P),_=new Float32Array(3*P),T=Array.from({length:P},(e,t)=>({life:1.6+2.3*Math.abs(Math.sin(12.9*t)),phase:Math.abs(Math.sin(78.233*t+1.7)),rise:.42+.62*Math.abs(Math.sin(3.71*t+.3)),swirl:.1+.24*Math.abs(Math.cos(5.1*t)),windX:.12+.16*Math.abs(Math.sin(9.2*t))})),A=new t.ld;A.setAttribute("position",new t.f5(E,3).setUsage(t.DT)),A.setAttribute("color",new t.f5(_,3).setUsage(t.DT)),A.boundingSphere=new t.L0(new t.cE(a.x,(0,C.v)(a)+3,a.z),26);let F=new t.sy(A,new t.Nj({size:.075,map:(0,y.glowTexture)(!0),vertexColors:!0,transparent:!0,depthWrite:!1,blending:t.tq,sizeAttenuation:!0,opacity:.9}));F.name="CourtEmbers",F.renderOrder=5,r.add(F);let I=b[0]?.mesh.material,N=x.getObjectByName("CourtEmber")?.material,R=N?.emissiveIntensity??3,U=I?.emissiveIntensity??3.4;return{root:r,barriers:k,douse(e,t,a){let i=0;for(let s of M)s.out<=a&&Math.hypot(s.x-e.x,s.z-e.z)<t&&(s.out=a+30,i++);return i},update(e){for(let t of b)t.mesh.visible=M[t.fire].out<=e,t.mesh.rotation.y=.16*Math.sin(.9*e+t.phase)+.05*Math.sin(2.7*e+2*t.phase),t.mesh.scale.set(1+.035*Math.sin(5.1*e+t.phase),1+.06*Math.sin(3.3*e+1.7*t.phase),1+.035*Math.cos(4.4*e+t.phase));let t=1+.075*Math.sin(5.3*e)+.045*Math.sin(9.1*e+1.3);if(I&&(I.emissiveIntensity=U*t),N&&(N.emissiveIntensity=R*(1+.09*Math.sin(3.7*e+.6))),z.forEach((t,a)=>{t.intensity=M[S[a]].out>e?0:16*(.86+.12*Math.sin(7.1*e+2.2*a)+.06*Math.sin(13.3*e+a))}),P){for(let t=0;t<P;t++){let a=M[Math.floor(t/D)],i=T[t],s=(e/i.life+i.phase)%1,o=3*t,r=i.swirl*s+.05*Math.sin(3.1*e+20*i.phase),n=31*i.phase+2.7*s;E[o]=a.x+Math.cos(n)*r+i.windX*s*s*a.scale,E[o+1]=a.y+s*i.rise*a.scale,E[o+2]=a.z+Math.sin(n)*r-.1*s*s;let l=a.out>e?0:Math.min(1,s/.08)*(1-Math.max(0,(s-.45)/.55))**1.6;_[o]=+l,_[o+1]=l*(.42+.34*(1-s)),_[o+2]=.14*l}A.attributes.position.needsUpdate=!0,A.attributes.color.needsUpdate=!0}}}}(this.sea,e,this.data.textures,this.data.court,a)}illumination(e){let t=this.sim,a=t.j.hour,i=t.below,s=!i&&t.diving&&this.eye.position.y<t.surface({x:this.eye.position.x,z:this.eye.position.z})-.051,o=(0,C.m)(a),r=t.storm,n=1-o,l=a<10||a>16.54,c=(0,C.O)(Math.sin((a-6.2)*Math.PI/13.87),.21,1),h=a>12?-1:1,u=this.sunDir.value.set(.62*h,.67*c+.008,-.96,o),d=r&&Math.sin(5.21*t.time+Math.sin(2.7*t.time))>.987;this.wind.value=t.swell,this.tint.value.setHex(l?0xfbe0c0:0xc0dce9),r&&this.tint.value.setHex(8031640);let f=this.scene.fog;if(f.color.copy(this.tint.value).lerp(this._tmpCol.setHex(2177358),n),f.density=i?.018:s?.058:"Mist"===t.weather?.0076:r?.0052:t.night?.0042:.00265,i?f.color.setHex(1323318):s&&f.color.setHex(1330010),this.scene.background.setHex(s?1330010:i?1386282:0x98c7cd),this.terrain.sky.visible=!s&&!i,this.sea.visible=!i,this.terrain.keels.forEach(e=>e.w=0),this.ambient.color.setHex(i?9691616:s?3986897:l?0xffe6cc:0xdcecff).lerp(this._tmpCol.setHex(6593510),.76*n),this.ambient.intensity=i?1.02:s?2.4:.95*o+.52,this.ambient.groundColor.setHex(i?9399118:5208178),this.sun.color.setHex(i?9764330:s?8972799:l?0xffc678:0xffeed2).lerp(this._tmpCol.setHex(8567551),n),this.sun.intensity=i?1.18:d?5.2:r?1.08:(l?3.55:3.25)*o+.45,this.rim.position.set(t.j.x-55*u.x,t.y+22,t.j.z-55*u.z),this.rim.color.setHex(i?3716784:l?8309480:9625589).lerp(this._tmpCol.setHex(3894949),n),this.rim.intensity=i?.45:r?.25:.62*o+.18,!this.low||t.time-this.lastLight>12||this.lightOrigin.distanceToSquared(this.sun.target.position)>90||this.gl.shadowMap.needsUpdate){let e=68/this.sun.shadow.mapSize.x*2,a=Math.round(t.j.x/e)*e,i=Math.round(t.j.z/e)*e;this.sun.target.position.set(a,t.y,i),this.sun.position.set(a+96*u.x,t.y+105*Math.max(.54,u.y),i+98*u.z),this.lastLight=t.time,this.gl.shadowMap.needsUpdate=!0}this.lightOrigin.set(t.j.x,t.y,t.j.z),this.gl.toneMappingExposure=i?1.18:l?1.08:1.02+.22*n,this.sun.castShadow=!i&&!s,this.updateIBL(o,l,r,i,s);let m=t.location,p=m<8?(0,T.M)(m):t.j;if(this.fire.visible=!i&&m<8&&42>(0,C.I)(p,t.j),this.fire.visible){this.fire.position.set(p.x,(0,C.v)(p)+1.08,p.z);let e=1+.16*Math.cos(17.3*t.time)+.09*Math.sin(29.1*t.time);this.fire.intensity=(6.2+8.5*n)*e}if(this.atmoPass){let a=this.atmoPass.uniforms;a.uTime.value=t.time,this.underwaterBlend=(0,C.y)(this.underwaterBlend,+!!s,(0,C.O)(6*e,0,1)),this.impactBlend=(0,C.y)(this.impactBlend,(0,C.O)(2.2*t.combat.flash+8*t.combat.impact,0,1),(0,C.O)(12*e,0,1)),a.uUnderwater.value=this.underwaterBlend,a.uImpact.value=t.settings.motion?this.impactBlend:0,a.uVignette.value=i?.34:t.inBattle?.28:.2;let n=this.ray.set(this.eye.position.x+500*u.x,this.eye.position.y+500*u.y,this.eye.position.z+500*u.z).project(this.eye),c=n.z<1&&n.z>-1;a.uSunScreen.value.set((n.x+1)*.5,(n.y+1)*.5);let h=!c||i||s||r?0:(0,C.O)(1-.55*Math.hypot(n.x,n.y),0,1);a.uSunStrength.value=h*o*(l?1.15:.65),a.uSunColor.value.setHex(l?0xffc278:0xffe8c6)}}camera(e){let t=this.sim,a=t.j,i=this.eye,s=a.yaw-(t.sailing&&a.aboard>=4&&!t.first?.28:0),o=t.diving?(0,C.O)(t.pitch,-.5,.24):t.pitch,r=t.sailing,n=t.swimming,l=r&&a.aboard>=4,c=t.first,h=c?1.6:l?6.8:r?1.94:n?t.diving?.62:1.16:t.crouch?1.02:1.32,u=c||r?0:(0,C.O)(.085*t.speed,0,.65),d=this._tmpV1.set(Math.sin(t.facing)*u,0,-Math.cos(t.facing)*u);if(t.inBattle&&!r&&!c){let e=t.combat.nearest;e&&12>(0,C.I)(a,e)&&(d.x+=(e.x-a.x)*.14,d.z+=(e.z-a.z)*.14)}this.lookAhead.lerp(d,(0,C.O)(1-Math.exp(-(5.5*e))));let f=!t.settings.motion||r||n||t.glide?0:Math.sin(this.t*(3.2+1.45*t.speed))*(0,C.O)(t.speed/7,0,1)*(c?.032:.014)+.006*Math.sin(1.8*this.t),m=this._tmpV2.set(a.x+this.lookAhead.x,t.y+h+f,a.z+this.lookAhead.z);(!this.locked||this.anchor.distanceTo(m)>7)&&(this.anchor.copy(m),this.locked=!0),this.anchor.lerp(m,c?1:(0,C.O)(1-Math.exp(-e*(this.low?14:18))));let p=c?.036:l?43:r?8.6:n?4.65:t.inBattle?5.35:4.05;if(!c)for(let e=.61;e<p;e+=.31){let i=(0,C.S)(a,s+Math.PI,e*Math.cos(o)),n=this.anchor.y+Math.sin(o)*e;if((t.below?Math.abs(i.x)>7.39||i.z<-56||i.z>7:(0,C.v)(i)>n-.29)||!t.below&&!r&&t.barriers.some(e=>e.h>n&&!e.tree&&Math.abs(i.x-e.x)<e.r+.07&&Math.abs(i.z-e.z)<e.r+.07&&(0,C.I)(i,e)<e.r+.07)){p=Math.max(.76,e-.48);break}}let g=c?0:l?2.1:r?0:t.inBattle&&!n?.78:.34;this.camTrauma=Math.max(this.camTrauma*Math.exp(-(7.5*e)),t.shake);let x=t.settings.motion?this.camTrauma*this.camTrauma*.48:0,v=(Math.sin(67.3*this.t)+.5*Math.cos(113.7*this.t))*x*.22,w=(Math.cos(79.1*this.t)+.5*Math.sin(131.2*this.t))*x*.22;i.position.set(this.anchor.x-Math.sin(s)*p*Math.cos(o)+g*Math.cos(s)+v,this.anchor.y+Math.sin(o)*p+w,this.anchor.z+Math.cos(s)*p*Math.cos(o)+g*Math.sin(s)),t.below||t.diving||(i.position.y=Math.max(t.surface(a)+.24,i.position.y));let y=t.settings.motion?-(.18*t.glideBank)+Math.sin(43*this.t)*x*.08:0;this.camRoll=(0,C.y)(this.camRoll,y,(0,C.O)(8*e)),i.rotation.set(-o+Math.sin(53*this.t)*x*.06,-s+Math.cos(47*this.t)*x*.05,this.camRoll,"YXZ");let b=t.settings.motion?(0,C.O)(42*t.combat.impact,0,4.5):0,M=(c?69:this.w<this.h?68:53)+(t.settings.motion&&!c?(0,C.O)((t.speed-4.5)*1.05,0,7.5):0)-5.5*!!t.combat.guard-(t.combat.charge>.1?3.5*(0,C.O)(2*t.combat.charge):0)-b,z=(0,C.y)(i.fov,M,this.lastUI<0?1:(0,C.O)(8.5*e));Math.abs(z-i.fov)>1e-4&&(i.fov=z,i.updateProjectionMatrix()),i.updateMatrixWorld()}updateScene(e){let a=this.sim,i=a.j;if(this.t=this.clock.value=a.time,this.cave&&(this.cave.hall.visible=a.below),a.below)this.cave||(this.cave=function(e,a,i){let s=new t.C9,o=new t.C9,r=new t.C9;s.add(o,r),e.add(s);let n=a.textures,l=e=>a.models.sovereign.getObjectByName(e),c=(0,C.r)(193),h=new t.aV({map:n.limestone,normalMap:n["limestone-normal"],roughnessMap:n["limestone-rough"],normalScale:new t.wq(1.55,1.55),color:0x9aa69d,roughness:.82,envMapIntensity:.95}),u=new t.aV({map:n.limestone,normalMap:n["limestone-normal"],roughnessMap:n["limestone-rough"],normalScale:new t.wq(1,1),color:7899004,roughness:.48,envMapIntensity:1.15}),d=new t.aV({map:n.rock,normalMap:n["rock-normal"],color:6252899,roughness:.78}),f=new t.aV({color:0x9d693c,roughness:.62,metalness:.29}),m=(e,t,a,i,s,r,n)=>eB(o,e,t,a,i,s,r,n,4.2),p=(e,t,a,i,s=1,r=0)=>eU(o,l(e),{x:t,z:i},a,r,s);m(u,0,-.58,-15.01,18,1.16,30.05),m(u,0,1.84,-48.06,23,1.12,18.24);for(let e=0;e<18;e++)m(u,0,2.4*e/18-.239,-30-.5*e-.25,18,.48,.508);for(let e=0;e<13;e++)m(u,0,.11*e-.18,.5*e+.25,18,.37,.508);for(let e of[-1,1]){for(let t of(m(h,8.7*e,5.21,-17,1.81,16,47),m(h,10*e,8,-48,1.56,15,18),[-6.9,-6.4,-4.715]))m(f,e*t,.011,-15,.041,.012,30);for(let t of[1,5.1,8.3,10.75])m(h,7.61*e,t,-17,1.14,.43,48);for(let t of[-4,-14,-24,-34,-44,-54]){let a=(0,C.p)({x:0,z:t});p("WatchStone",6.3*e,a-.14,t,1.32,-(.5*e)*Math.PI),p("WatchStone",6.3*e,a+5.18,t,1.23,-(.5*e)*Math.PI),p("SunRelief",5.37*e,a+2.78,t,.65,-(.5*e)*Math.PI),1===e&&m(h,0,a+10.33,t,16.6,.69,1.63);for(let s=0;s<(i?1:3);s++)p("Vessel",e*(5.6+c()),a,t+1.97+2*c(),.44+.88*c())}for(let t of[-9,-19,-29,-37,-49]){let a=(0,C.p)({x:0,z:t});m(h,7.3*e,a+2.3,t,1.61,4.85,3.5),p("SunRelief",6.42*e,a+3,t,1.6,-e*Math.PI/2)}}for(let e of(m(h,0,5,-57,23,15,1.6),m(h,0,6,8,18,15,1),p("Lintel",0,1.22,6.98,1.06,Math.PI),p("Lintel",0,2.3,-54,.985),p("SunRelief",0,5.8,-53.52,2.52),[-1,1]))m(h,5.4*e,4,-54.54,3.52,3.21,3.24),p("WatchStone",5.4*e,5.5,-54.56,1.26);let g=eO(i);for(let e=0;e<(i?78:140);e++){let e=64*c()-57,a=(c()-.5)*22,i=new t.kE(g,d),s=2.68+4*c();i.position.set(a,14.74+(0,C.p)({x:a,z:e})+2*c(),e),i.rotation.y=c()*C.N,i.scale.set(s,4.96+3*c(),1.4*s),o.add(i)}for(let e=0;e<(i?68:180);e++){let e=60*c()-55,a=(c()>.5?1:-1)*(5.63+2.3*c()),i=.2+c()**3*1.2,s=new t.kE(g,d);s.position.set(a,(0,C.p)({x:a,z:e}),e),s.scale.set(i,.73*i,.9*i),o.add(s)}let x=new t.ht({map:n.fern,alphaTest:.46,side:t.Vs}),v=new t.CQ(2,1.9);for(let e=0;e<115;e++){let a=59*c()-54,i=(c()>.5?1:-1)*(5.92+1.6*c()),s=(0,C.p)({x:i,z:a}),r=new t.kE(v,x);r.position.set(i,s+(e%3==0?.68:10.11-2*c()),a),r.rotation.set(0,c()*C.N,e%3==0?0:Math.PI),r.scale.setScalar(.6+1.42*c()),o.add(r)}let w=(0,y.glowTexture)(),b=[],M=(e,a,i,s,o)=>{let n=new t.r$(new t.xK({map:w,blending:t.tq,transparent:!0,depthWrite:!1,color:s,fog:!1}));return n.position.set(e,a,i),n.scale.set(o,o,o),r.add(n),n},z=[];for(let e=0;e<7;e++)for(let a of[-1,1]){let i=1-8.72*e,s=(0,C.p)({x:0,z:i}),o=a*(6===e?3.9:5.24);m(h,o,s+.53,i,.62,1.24,.62),m(f,o,s+1.25,i,.77,.21,.81),b.push(M(o,s+1.65,i,0xff7321,3.8)),M(o,s+1.65,i,0xffb640,1.06),M(o,s+1.59,i,0xffe896,.41).scale.y=1.3,z.push(new t.cE(o,s+1.75,i))}let S=Array.from({length:i?3:6},()=>{let e=new t.SN(0xff771d,24,11,1.56);return r.add(e),e}),k=new t.SN(6750188,55,28,1.48);r.add(k),k.position.set(0,6,-50);let D=new t.SN(6287359,64,32,1.45);r.add(D),D.position.set(3,8,-23);let P=M(0,5.9,-52.5,2798757,11);P.material.opacity=.3;let E=new t.kE(new t.fa(1.48,.037,7,66),new t.p$({color:0xebffc8}));E.position.set(0,5.8,-52.78),r.add(E);let _=new t.Zg({uniforms:{tint:{value:new t.Es(0xaaffff)}},vertexShader:"varying vec2 v; void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",fragmentShader:"uniform vec3 tint;varying vec2 v;void main(){float strength=sin(3.14159*v.x)*sin(3.14159*v.y);gl_FragColor=vec4(tint,strength*strength*.118);}",depthWrite:!1,side:t.Vs,transparent:!0,blending:t.tq});for(let e=0;e<27;e++){let a=new t.kE(new t.CQ(1.6+4*c(),17),_);a.position.set(.25+5.39*c(),7.4,-14-e%3*16-3.59*c()),a.rotation.z=-.52,r.add(a)}let A=T.t.map(e=>{let a=(0,C.p)(e),i=new t.p$({color:0xff9550,transparent:!0,opacity:.36,side:t.Vs,blending:t.tq,depthWrite:!1}),s=new t.kE(new t.qZ(.95*e.r,e.r,62,1),i);s.rotation.x=-Math.PI/2+(e.z<-30&&e.z>-39?Math.atan(2.4/9):0),s.position.set(e.x,a+.068,e.z),r.add(s);let o=new t.kE(new t.o1(.93*e.r,.98*e.r,1.19,42,1,!1),i.clone());return o.position.copy(s.position),r.add(o),{ring:s,pool:o,y:a}}),F=[6750188,6408959,9830284,0xffdb92,6355967,8427007,0xff5618,0xb0f8ff],I=new t.C9;I.position.set(0,5.8,-52.89),r.add(I);for(let e=0;e<31;e++){let a=e/31*C.N,i=new t.r$(new t.xK({map:w,color:0xfcfbbf,transparent:!0,depthWrite:!1,blending:t.tq})),s=2.2+e%3*.42;i.position.set(Math.cos(a)*s,Math.sin(a)*s,.5),i.scale.setScalar(e%2?.47:.94),I.add(i)}let N=new t.C9;s.add(N);for(let e=0;e<12;e++){let a=e%2?5:-5,i=-7-7.6*Math.floor(e/2),s=new t.C9;s.position.set(a,(0,C.p)({x:a,z:i}),i),N.add(s),eU(s,l("SunRelief"),{x:0,z:0},1,-(1.2*Math.sign(a)),.76);for(let e=0;e<8;e++){let a=e*C.N/8,i=new t.kE(new t.o1(.041,.041,2,6),f);i.position.set(.84*Math.cos(a),1,.84*Math.sin(a)),s.add(i)}for(let e of[.22,1.81]){let a=new t.kE(new t.fa(.84,.054,4,15),f);a.rotation.x=Math.PI/2,a.position.y=e,s.add(a)}}return eL(o),s.visible=!1,{hall:s,update(e){if(!e.below)return;let t=e.j,a=e.time;I.rotation.z=.17*a,E.material.color.setHex(F[t.cave]),k.color.copy(E.material.color),D.color.copy(k.color),P.material.color.copy(k.color),N.visible=7===t.cave||5===t.cave;let i=e.task?.inside&&5===t.cave?"Open the three cages"===e.task.label?t.done:3:0;N.visible&&N.children.forEach((a,s)=>{a.visible=!(7===t.cave?t.flags.includes("araya_free"):t.flags.includes("court_itana"))&&s>=(5===t.cave?i:e.task?.inside&&"touch"===e.task.kind?t.done:0)}),_.uniforms.tint.value.copy(k.color);for(let e=0;e<S.length;e++){let i=Math.min(z.length-1,Math.max(0,2*Math.round(-t.z/8.72-S.length/4+.5))+e);S[e].position.copy(z[i]),S[e].intensity=30+3.6*Math.sin(e+11*a)}b.forEach((e,t)=>{e.material.opacity=.64+.14*Math.sin(12*a+t)}),E.scale.setScalar(1+.04*Math.sin(2.4*a)),A.forEach(({ring:e,pool:i,y:s},o)=>{let r=(0,T.$)(o,a,t.cave);e.position.x=i.position.x=r.x,e.scale.setScalar(r.r/T.t[o].r),i.scale.set(r.r/T.t[o].r,1,r.r/T.t[o].r);let n=(0,T.k)(o,a,t.cave);e.material.opacity=.22+.212*n,e.material.color.setHex(n>2.4?0xff481b:0xffae3f),i.material.color.copy(e.material.color),i.material.opacity=n>2.71?.45:.052,i.position.y=s-.59+(n>2.71?.95*Math.sin((n-2.71)*4):0)})}}}(this.scene,this.data,this.low)),this.cave.hall.visible=!0,this.cave.update(a),a.barriers=[];else{let e=(0,C.a)(i);for(let e of C.h){let a=(0,C.I)(e,i)-Math.max(e.rx,e.rz);if(!this.biomes.has(e.id)&&a<(e.id<8?76:38)){let a=function(e,a,i,s,o,r,n,l,c){var h;let u,d,f,m,p,g,x,v,w,{textures:y,models:b,legacy:M}=i,z=a.id,S=z<8,k=0===z,D=6===z,P=7===z,E=new t.C9,_=new t.C9,A=new t.C9,F=new t.C9,I=new t.C9;E.add(_,A,F),_.add(I),e.add(E);let N=e=>b.sovereign.getObjectByName(e),R=e=>M.getObjectByName(e),U=(0,C.r)(3641+63*z),B=(e,t)=>e+(t-e)*U(),O=[],L=[],V=[],W=[[],[],[],[]],j=new t.aV({map:y.limestone,normalMap:y["limestone-normal"],roughnessMap:y["limestone-rough"],normalScale:new t.wq(1.05,1.05),roughness:.96,envMapIntensity:.85}),G=(e,t,i,s,o=!1)=>{let r={...e,r:t,h:o?99:i+(0,C.v)(e,a),...s&&{k:s,id:(0,em.l)(z,e.x,e.z,s)}};return O.push(r),r},H=new Map,q=new Set,Y=new Map,$=new Map,Z=new Set,Q=[],X=(e,t,a,i)=>(Q.push({obj:e,k:t,r:a,h:i}),e),K=(e,t)=>{for(;t.has(e.id);)e.id+=8},J=(e,t)=>O.some(a=>Math.abs(e.x-a.x)<a.r+t&&Math.abs(e.z-a.z)<a.r+t&&(0,C.I)(e,a)<a.r+t),ee=(e,t,i,s=0,o=1,r=0,n=I)=>{let l=(0,C.t)(z,t,i);return eU(n,e,l,(0,C.d)(l,a)+r,s,o)},et=(e,t,i,s)=>{let o=(0,C.t)(z,e,t),r=(0,C.d)(o,a);if(r<.18)return;let n={...o,y:r,scale:i,yaw:s,light:B(.79,1.27)};L.push(n),n.bar=G(o,.19*i,6.4*i,"palm"),K(n.bar,Y),Y.set(n.bar.id,n)},ea=(e,t,a,i)=>W[e].push({...t,y:a,yaw:U()*C.N,scale:i,light:B(.74,1.22)}),ei=(e,t,s,o=1,r=!1)=>{let n=(0,C.t)(z,e,t);if(.58>(0,C.d)(n,a)||J(n,3.34*o)||6>(0,C.I)(n,(0,C.J)(z)))return!1;let l=G(n,3.04*o,5.35*o,"hut",!0);if(P){let e=B(5.3,9.5),t=(0,C.d)(n,a);eB(I,j,n.x,t+.5*e-1.4,n.z,6*o,e,6*o),eB(I,j,n.x,t+e-1.45,n.z,6.71*o,.58,6.71*o)}else{let c=ee(r?b.bohio:i.house,e,t,s,o,r?-.18:-.03);r&&(l.b=!0,K(l,H),H.set(l.id,{obj:c,p:n,y:(0,C.d)(n,a)-.18,rot:s,size:o,par:I,bar:l}),Z.add(c)),!r&&(X(ee(R("pots"),e+3.61*Math.sin(s),t+3.61*Math.cos(s),U()*C.N,.83),"prop",.5,.8),.48>U()&&X(ee(N("Vessel"),e+2.81,t+2.4,s,B(.65,1.2)),"prop",.4,.9)),Math.abs(e)>28&&ee(b.column,e,t+1,0,.56,-2.3)}return!0};if(S){let e=(0,C.q)(z),t=(0,C.d)(e,a);for(let a of(eU(A,b.temple,e,t,Math.PI,1),G(e,1.22,6,"column"),[-1,1]))for(let t of[-1,1])G({x:e.x+2.82*a,z:e.z+2.8*t},.56,6,"column");let i=(0,C.J)(z),s=(0,C.d)(i,a);eU(A,N("Lintel"),i,s-.22,Math.PI,.91);let o=eU(A,N("SunRelief"),i,s+4.94,Math.PI,.96);for(let e of(o.position.z-=.91,[-1,1]))for(let t of(G({x:i.x+2.32*e,z:i.z},.76,6,"column"),[-3,-9])){let s={x:i.x+3.83*e,z:i.z+t};eU(A,N("WatchStone"),s,(0,C.d)(s,a)-.28,Math.PI,.81),G(s,.53,3.5,"column")}for(let a=0;a<9;a++){let i=e.x+10.6*Math.cos(a/8*Math.PI),s=e.z+10.6*Math.sin(a/8*Math.PI);eU(A,b.column,{x:i,z:s},t-.17,-a/8*Math.PI,.95),G({x:i,z:s},.59,4,"column")}eU(I,b.pier,(0,C.t)(z,0,2.44),0,Math.PI/2,1);let r=(0,T.M)(z);eU(I,b.fire,r,(0,C.d)(r,a),0,1),G(r,.55,1.04,"column",!0);let n=(0,T.P)(z),l=eU(I,b.stall,n,(0,C.d)(n,a),-.48),c=G(n,1.11,2.1,"stall",!0);if($.set(c.id,l),Z.add(l),!D){[[-9.75,36.5,1.56,1.08],[10.65,37,-1.64,1.09],[-12.7,17.3,.98,1.08],[14.5,16.1,-.86,.86],[-13.2,47.3,1.7,.93],[11.89,49,-1.9,1.13],[-25,33,2.28,1.22],[22,33,3.42,.93],[-26,18,.12,1.1],[27.54,15,.24,.96]].forEach(([e,t,a,i],s)=>ei(e,t,a,i,3===s||4===s));let e=k?28:P?19:7;for(let t=0;t<160&&e>0;t++){let a=t%2==0?-1:1;ei(a*(17+Math.floor(t/2)%5*10+B(-2,2)),37+Math.floor(t/10)%6*9+B(-.6,1.4),a*(Math.PI/2+B(-.33,.38)),B(.79,1.15),!0)&&e--}for(let[e,t,a,i]of(ee(R("weaver"),-9,24,1.67,1.06),X(ee(R("pots"),-5.43,28,.41),"prop",.5,.8),X(ee(b.stall,-17,24,.33,1.1),"stall",1.1,2.1),X(ee(N("Vessel"),6.33,23.51,-.41,.72),"prop",.4,.9),[[-4.73,38,1.43,2.66],[5.56,35.8,1.12,-2.93],[8.77,18.9,1.32,-.28],[-8.45,15,1.12,2.5],[-11.58,7.4,1.51,1.15],[15,7,1.35,.74],[-5.6,49,1,2.7],[8.41,48.8,1.4,2]]))et(e,t,a,i);for(let[e,t]of[[-3.15,5.3],[3.11,5.3],[-7.2,39.3],[6.2,41],[-18,18],[23,24]])ee(N("Banner"),e,t,.7*Math.sign(e),1.34);for(let e=-1;e<=1;e+=2)ee(b.canoe,12*e,-3,.61*e,1,-(0,C.d)((0,C.t)(z,12*e,-3),a)),X(ee(b.stall,31*e,24,.6*e,1.1),"stall",1.1,2.1)}if(P)for(let e of[-1,1]){for(let t=0;t<7;t++){let i=(0,C.t)(z,e*(10+10*t),58),s=(0,C.d)(i,a);eB(_,j,i.x,s+2,i.z,9.88,10,4.2),G(i,4,7,"hut")}for(let t of[9,36,71]){let i=(0,C.t)(z,e*t,58),s=(0,C.d)(i,a);eB(_,j,i.x,s+4,i.z,8,18,8),eB(_,j,i.x,s+12.6,i.z,9,.82,9);for(let e=-4;e<4;e+=2.2)eB(_,j,i.x+e,s+13.41,i.z-3.9,.92,1.1,1.01)}}if(z<6)for(let e=0;e<2;e++){let t=(0,C.j)(z,e);eU(A,b.stall,t,(0,C.d)(t,a),.56,1.4),eU(A,R("pennant"),t,(0,C.d)(t,a),0,2.16);let i={x:t.x+4,z:t.z-2},s=eU(A,b.bohio,i,(0,C.d)(i,a)-.5,.35,.86);H.set((0,em.l)(z,i.x,i.z,"hut"),{obj:s,p:i,y:(0,C.d)(i,a)-.5,rot:.35,size:.86,par:A}),q.add(s)}}if(8===z||9===z||19===z||24===z){let e={x:a.x,z:a.z};for(let t=0;t<400;t++){let t={x:a.x+B(-(.68*a.rx),.68*a.rx),z:a.z+B(-(.68*a.rz),.68*a.rz)};(0,C.d)(t,a)>(0,C.d)(e,a)&&(e=t)}let t=(0,C.d)(e,a);eU(A,b.temple,e,t-1.5,.6,1.36)}if(z<26){for(let e=0;e<(D?75:S?547:63);e++){let e=U()*C.N,t=B(.72,1.013),i=Math.sin(e)*a.rx*t,s=a.rz+Math.cos(e)*a.rz*t,o=(0,C.t)(z,i,s);J(o,1.87)||6>Math.abs(i)||S&&s<60&&22>Math.abs(i)||3>(0,C.e)(a,i,s-a.rz)||(0,C.d)(o,a)>24||et(i,s,B(.58,1.42),C.N*U())}for(let e=0;e<(S?11400:1300);e++){let e=B(-(1.12*a.rx),1.12*a.rx),t=B(-(1.12*a.rz),1.12*a.rz),i={x:a.x+e,z:a.z+t},s=(0,C.d)(i,a),o=t+a.rz;if(s<1.44||o<50&&42>Math.abs(e)||S&&5>(0,C.e)(a,e,t)||S&&14>(0,C.I)(i,(0,C.q)(z))||D&&s>50||J(i,.86))continue;let r=B(3.7,11.6)*(2===z?1.36:1);o<75&&(r*=.78),ea(0,i,s-.161*r,r)}for(let e=0;e<(S?8300:1100);e++){let t=e<3700&&S,i=B(-1,1)*(t?64:a.rx),s=t?B(6,84)-a.rz:B(-a.rz,a.rz),o={x:a.x+i,z:a.z+s},r=(0,C.d)(o,a);if(r<1.17||S&&(0,C.e)(a,i,s)<1.1+1.56*U()||D&&r>50||S&&10>(0,C.I)(o,(0,C.q)(z))||J(o,.21))continue;let n=.34>U()?2:U()>.78?1:3,l=B(.39,1.16)*[1,1.84,.99,.69][n];ea(n,o,r-.063,l)}}for(let e=0;e<(S?2850:470);e++){let e=B(-(1.13*a.rx),1.13*a.rx),t=B(-(1.13*a.rz),1.13*a.rz),i={x:a.x+e,z:a.z+t},s=(0,C.d)(i,a);if(s<-2.5||S&&14>(0,C.I)(i,(0,C.q)(z)))continue;let o=t+a.rz,r=U()**3*(D?5.1:3.9)+.17;(2.1>(0,C.e)(a,e,t)||S&&o<64&&28>Math.abs(e))&&(r*=.086),!(r>.31&&J(i,.43))&&(V.push({...i,y:s-.28*r,yaw:C.N*U(),scale:r,light:B(.72,1.11)}),r>2.2&&G(i,.69*r,.43*r,"boulder"))}for(let{obj:e,k:t,r:a,h:i}of Q){let s=G({x:e.position.x,z:e.position.z},a,i,t,"stall"===t);K(s,$),$.set(s.id,e),Z.add(e)}if(n){let e=e=>{let t=0;for(let a of e)(0,C.I)(a,n)>21&&(e[t++]=a);e.length=t};e(L),e(V),W.forEach(e);for(let e=O.length-1;e>=0;e--)19>(0,C.I)(O[e],n)&&O.splice(e,1)}let es=[];if(c?.length){let e=e=>"bohio"===e?b.bohio:"fire"===e?b.fire:"pots"===e?R("pots"):i.frontier?.getObjectByName(e),s=c.flatMap(eR),o=(e,t=1,a=0)=>s.some(i=>(0,C.I)(e,i)<i.r*t+a),r=(e,t=1,a=0)=>{let i=0;for(let s of e)o(s,t,a)||(e[i++]=s);e.length=i};r(L),r(V,1,5),r(W[0]),r(W[1]),r(W[2],.7);for(let e=O.length-1;e>=0;e--)("palm"===O[e].k?o(O[e]):"boulder"===O[e].k&&o(O[e],1,5))&&O.splice(e,1);for(let i of c){let s=new t.C9;for(let t of eN(i)){let i=e(t.name);if(i)for(let e of(eU(s,i,t,(0,C.d)(t,a)-.18*("bohio"===t.name),t.yaw,t.size),t.bars))G(e,e.r,0,void 0,!0)}s.children.length&&(E.add(s),es.push({at:i,g:s}))}}let eo=[];if(z<26){let e=o?12.5:8.5,t=new Map,i=t=>Math.floor(t/e),s=T.S.filter(e=>e.site===z);for(let o of W[0]){let r=i(o.x),n=i(o.z),l=!J(o,1.6)&&(0,C.e)(a,o.x-a.x,o.z-a.z)>7.5&&!s.some(e=>6>(0,C.I)(e,o));for(let a=-1;l&&a<=1;a++)for(let i=-1;l&&i<=1;i++)t.get((r+a)*8192+n+i)?.some(t=>(0,C.I)(t,o)<e)&&(l=!1);if(!l)continue;let c={x:o.x,z:o.z,y:(0,C.d)(o,a),yaw:o.yaw,scale:1,light:o.light};c.bar=Object.assign(G(o,0,0,void 0,!0),{tree:!0}),eo.push(c);let h=8192*r+n,u=t.get(h);u?u.push(c):t.set(h,[c])}}let er={value:6.5},en={value:1.58},el=L.slice(),ec=W.flat(),eh=[],eu=(0,em.C)(l?.list),ed=(0,em.E)(l?.mask),ef=new Set,ep=[];for(let e=O.length-1;e>=0;e--){let t=O[e],i=null==t.id?0:eu.get(t.id)??0;if(!i)continue;let s={island:z,id:t.id,k:t.k,state:Math.min(i,2),x:t.x,z:t.z,y:(0,C.v)(t,a),size:t.r},o=$.get(t.id);if("palm"===t.k&&Y.has(t.id))t.s=s.state,i>=2?(ef.add(Y.get(t.id)),t.r=.25,t.h=(0,C.v)(t,a)+.6):ep.push(Y.get(t.id));else if("prop"===t.k&&i>=2&&o)o.removeFromParent(),Z.delete(o),O.splice(e,1);else{if("stall"!==t.k||!o)continue;t.s=s.state=1,o.rotation.x+=.07}eh.push(s)}let eg=new Map,ex=(e,i,s,o)=>{o&&(i.par===A?e0:eJ).edit(i.obj,e=>e.scale(e5)),i.obj.removeFromParent();let r=s>=2;i.obj=eU(i.par,r?b["bohio-ruin"]:b.bohio,i.p,i.y,r?i.rot+.618*e%1*C.N:i.rot,i.size),r||i.obj.traverse(e=>{var a;let i;e instanceof t.kE&&(a=e.material,(i=eg.get(a))||((i=a.clone()).color.multiplyScalar(.3),eg.set(a,i)),e.material=i)}),i.bar&&(i.bar.s=s,r&&(i.bar.r*=.75,i.bar.h=(0,C.v)(i.bar,a)+2.4))};for(let[e,t]of H){let i=Math.min(eu.get(e)??0,2);i&&(eh.push({island:z,id:e,k:"hut",state:i,x:t.p.x,z:t.p.z,y:(0,C.v)(t.p,a),size:t.bar?.r??3}),ex(e,t,i,!1))}if(ef.size){let e=0;for(let t of L)ef.has(t)||(L[e++]=t);L.length=e}if(ed.size)for(let e=1;e<4;e++){let t=0;for(let a of W[e])ed.has((0,em.t)(z,a.x,a.z))||(W[e][t++]=a);W[e].length=t}let ev=new Map;for(let e=1;e<4;e++)W[e].forEach((t,a)=>{let i=(0,em.t)(z,t.x,t.z),s=ev.get(i);s?s.push([e,a]):ev.set(i,[[e,a]])});let ew=new Set(ev.keys()),ey=new t.aV({map:y.bark,normalMap:y.barkNormal,roughnessMap:y["palm-bark-rough"],normalScale:new t.wq(1.15,1.15),roughness:.95,envMapIntensity:.72,color:0xe6d6ba,vertexColors:!0}),eb=(0,eM.I)(y.rock,y["rock-normal"],y["rock-rough"],y["cloud-noise"],D?6775909:0xc3b79d,.37,o),ek=[y.tree,y.banana,y.fern,y.grassTuft],eC=eS(F,ez(!1),ey,L,!0),eI=eS(F,ez(!0),e_(y.frond,s,.19),L,!0),eV=W.map((e,a)=>eS(F,function(e){let a=new t.ld,i=[],s=[],o=[],r=[],n=[];for(let t=0;t<3;t++){let a=t*Math.PI/3,l=Math.cos(a),c=Math.sin(a),h=[0,.5,1],u=i.length/3;for(let a of h){let o=a*a*.14*(t%2==0?1:-1);for(let t of[-.5,.5]){i.push(l*t*e+c*o,a*(1-.04*a),c*t*e-l*o),s.push(t+.5,a),n.push(.28*c,.92,-(.28*l));let h=.26+.82*Math.pow(a,.85);r.push(.96*h,1.03*h,.88*h)}}o.push(u,u+1,u+2,u+2,u+1,u+3),o.push(u+2,u+3,u+4,u+4,u+3,u+5)}return a.setIndex(o),a.setAttribute("position",new t.ki(i,3)),a.setAttribute("uv",new t.ki(s,2)),a.setAttribute("normal",new t.ki(n,3)),a.setAttribute("color",new t.ki(r,3)),a}([1.21,1.23,1.47,1.12][a]),e_(ek[a],s,[.074,.068,.05,.074][a],3===a?2:+!o,a?1===a?er:void 0:en),e,a<=1)),eW=[eC,eI,eS(F,eO(o),eb,V,!o),...eV];for(let e of ep)eI.hide(L.indexOf(e));let ej=o?64:256,eG=new t.t,eH=new t.aV({map:y.bark,color:0xc9b08a,roughness:.95}),eq=new t.aV({color:0xd9b887,roughness:.9}),eY=new t.YJ(new t.o1(.85,1,1,10),[eH,eq,eH],ej);eY.count=0,eY.castShadow=eY.receiveShadow=!o,eY.frustumCulled=!1,F.add(eY);let e$=0,eZ=(e,t,a,i,s,o,r)=>{eG.position.set(e,t,a),eG.rotation.set(0,o,r?Math.PI/2:0,"YXZ"),eG.scale.set(i,s,i),eG.updateMatrix(),eY.setMatrixAt(e$++%ej,eG.matrix),eY.count=Math.min(ej,e$),eY.instanceMatrix.needsUpdate=!0},eQ=e=>{let t=.2*e.scale,i=3.1*e.scale,s={x:Math.sin(e.yaw),z:-Math.cos(e.yaw)};eZ(e.x,e.y+.27,e.z,t,.55,0,!1);let o={x:e.x+s.x*(1.2+i/2),z:e.z+s.z*(1.2+i/2)};eZ(o.x,(0,C.d)(o,a)+.8*t,o.z,.85*t,i,Math.atan2(s.x,s.z),!0)};if(ef.forEach(eQ),S)for(let e=0;e<(o?16:49);e++){let e=(.5>U()?-1:1)*B(3.2,16),t=B(8,57);(0,C.e)(a,e,t-a.rz)>1.94&&ee(N("Flowers"),e,t,C.N*U(),B(.65,1.49))}let eX=(h={spots:eo,plateNear:en,bark:y.bark,leaf:y.grass},u=!0,d=!1,f=new t.C9,m=[],p=[],g=[],F.add(f),v=6===(x=a.id)||3===x||7===x?"dry":5===x||x>7&&a.peak>100?"cloud":2===x||1===x||x>7&&a.peak>=68?"rainforest":"coast",w=(0,C.r)(7177+1777*a.id),{update(e,a,i){for(let n of(d||(d=!0,(!eT.has(v)&&eT.set(v,eA.loadAsync(`C:/Program Files/Git/aaa-native-resistance-game/flora/pack-${v}.glb`).then(({scene:e})=>(e.updateMatrixWorld(!0),e.children.map(e=>{let a=0,i=0,s=99,o=[];return e.traverse(e=>{if(!(e instanceof t.kE))return;let r=e.geometry.clone();r.setAttribute("position",eF(r.attributes.position)),r.attributes.normal&&r.setAttribute("normal",eF(r.attributes.normal)),r.applyMatrix4(e.matrixWorld),r.computeBoundingBox(),r.computeBoundingSphere(),r.userData.sharedAsset=!0,a=Math.max(a,r.boundingBox?.max.y??0);let n=!Array.isArray(e.material)&&e.material.name.includes("Bark");if(n)for(let e=0,t=r.attributes.position;e<t.count;e++)1>t.getY(e)&&(i=Math.max(i,Math.hypot(t.getX(e),t.getZ(e))));else s=Math.min(s,r.boundingBox?.min.y??0);o.push({geometry:r,bark:n})}),{meshes:o,height:a,trunk:Math.min(1.6,.8*i),crown:s}}).filter(e=>e.meshes.length))).catch(e=>{throw eT.delete(v),e})),eT.get(v)).then(e=>{if(!u||!e.length)return;let a=new t.aV({vertexColors:!0,side:t.Vs,roughness:.52,metalness:0,envMapIntensity:.72,color:0xe8f2c6}),i=new t.aV({vertexColors:!0,roughness:.88,metalness:0,envMapIntensity:.62,color:0xf4e5cc,side:t.de}),n=(e,t,a=!1,i)=>{e.onBeforeCompile=e=>{e.uniforms.floraclock=s,e.uniforms.florawind=r,a&&Object.assign(e.uniforms,eD);let o=i?"varying vec3 barkPoint; varying vec3 barkAxis;\n":"";e.vertexShader=`uniform float floraclock; uniform float florawind;
${o}${a?eP:""}${e.vertexShader}`.replace("#include <begin_vertex>",`
            #include <begin_vertex>
            ${i?"barkPoint = (instanceMatrix * vec4(position, 1.0)).xyz; barkAxis = mat3(instanceMatrix) * normal;":""}
            float height=max(0.,position.y);
            vec3 offset=instanceMatrix[3].xyz;
            float gust=sin(floraclock*1.4+offset.x*.103+offset.z*.079)+.37*sin(floraclock*2.2+offset.z*.18);
            float flex=height*(.21+.31*tanh(height*.32))*${t.toFixed(3)};
            transformed.x+=flex*gust*(.8+florawind*.30)+.016*sin(floraclock*5.8+position.z*5.1)*smoothstep(.18,1.1,height)*${t.toFixed(3)};
            transformed.z+=flex*.42*cos(floraclock*1.24+offset.z*.093);
          ${a?eE("smoothstep(.1,1.2,height)","floraclock",!1):""}`),t>.18?(i&&(e.uniforms.barkMap={value:i},e.fragmentShader=`${o}uniform sampler2D barkMap;
${e.fragmentShader}`.replace("#include <color_fragment>",`
                #include <color_fragment>
                vec3 lw = pow(abs(normalize(barkAxis)), vec3(4.0)); lw /= max(.0001, lw.x + lw.y + lw.z);
                vec3 lp = barkPoint * 1.8;
                vec3 lt = texture2D(barkMap, lp.yz).rgb * lw.x + texture2D(barkMap, lp.xz).rgb * lw.y + texture2D(barkMap, lp.yx).rgb * lw.z;
                diffuseColor.rgb *= mix(1., dot(lt, vec3(.333)) / max(.02, dot(textureLod(barkMap, vec2(.5), 12.).rgb, vec3(.333))), .9);
              `)),e.fragmentShader=(0,eM.x)(e.fragmentShader,5.5).replace("#include <lights_fragment_end>",`
              #include <lights_fragment_end>
              float sss = pow(1.0 - max(0.0, abs(dot(normalize(normal), normalize(vViewPosition)))), 2.1);
              reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(1.15, 1.30, 0.46) * (0.10 + 0.26 * sss);
            `)):i&&(e.uniforms.barkMap={value:i},e.fragmentShader=(0,eM.x)(`${o}uniform sampler2D barkMap;
${e.fragmentShader}`,4.2).replace("#include <color_fragment>",`
              #include <color_fragment>
              vec3 bw = pow(abs(normalize(barkAxis)), vec3(4.0)); bw /= max(.0001, bw.x + bw.y + bw.z);
              vec3 bp = barkPoint * .8;
              vec3 ridges = texture2D(barkMap, bp.yz).rgb * bw.x + texture2D(barkMap, bp.xz).rgb * bw.y + texture2D(barkMap, bp.yx).rgb * bw.z;
              diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(.333))), diffuseColor.rgb, .55) * ridges * 9.;
            `))},e.customProgramCacheKey=()=>`flora-${t}-${a}-${+!!i}`};n(a,.195,!o,o?void 0:h?.leaf),n(i,.16,!1,h?.bark);let l=Math.floor(w()*e.length),c=Array.from({length:o?9:17},(t,a)=>({model:e[(l+13*a)%e.length],points:[]}));for(let[e,t]of[[el,!0],[ec,!1]]){let a=c.filter(e=>e.model.height>2.82===t);if(!a.length)continue;let i=Math.min(e.length,(o?52:138)*(t?.68:1.4)),s=Math.max(1,Math.floor(e.length/Math.max(1,i)));for(let o=0;o<e.length&&o<i*s;o+=s){let i=e[o],s=i.y;if(s<("coast"===v?-.16:1)||"dry"===v&&s>73)continue;let r=a[Math.floor(w()*a.length)],n=.57+.58*w(),l=(w()-.5)*1.1,c=(w()-.5)*1.1,h=n*(t?.82:.96);r.points.push({x:i.x+(t?0:l),z:i.z+(t?0:c),y:i.y-.055,yaw:i.yaw+4*w(),scale:h,light:.79+.27*w()+.1*(0,C.k)(0,90,s)}),t&&i.bar&&!i.bar.s&&(i.bar.r=Math.max(i.bar.r,r.model.trunk*h))}}let d=c.filter(e=>e.model.height>2.82&&e.model.crown>1.7&&e.model.crown<99&&e.model.trunk<.8),x=new Set;if(d.length&&h)for(let e of h.spots){let t=d[Math.floor(w()*d.length)],a=Math.min(9,Math.max(.55,4.4/t.model.crown))*(.95+.3*w()),i={x:e.x,z:e.z,y:e.y-.055,yaw:e.yaw,scale:a,light:.79+.27*w(),reach:o?60:90};t.points.push(i),x.add(i),e.bar&&(e.bar.r=Math.max(.34,t.model.trunk*a))}for(let{model:e,points:t}of(x.size&&h&&(h.plateNear.value=30),c))if(t.length)for(let s of e.meshes){let r=eS(f,s.geometry,s.bark?i:a,t,!o&&e.height>3.3);m.push({show:r,far:e.height>3?o?98:155:o?45:72}),t.forEach((t,a)=>{x.has(t)||p.push({x:t.x,z:t.z,crown:!s.bark&&e.height>2.82,hide:()=>r.hide(a)})})}for(let e of p)g.some(t=>t(e))&&e.hide();m.length||(a.dispose(),i.dispose()),f.updateMatrixWorld(!0)}).catch(()=>{})),m))n.show(e,a,n.far*i)},hideWhere(e){for(let t of(g.push(e),p))e(t)&&t.hide()},dispose(){u=!1}}),eK=[...ef];eK.length&&eX.hideWhere(e=>eK.some(t=>.4>Math.hypot(e.x-t.x,e.z-t.z))),ep.length&&eX.hideWhere(e=>e.crown&&ep.some(t=>.4>Math.hypot(e.x-t.x,e.z-t.z))),ed.size&&eX.hideWhere(e=>ed.has((0,em.t)(z,e.x,e.z)));let eJ=eL(I,Z),e0=eL(A,q);E.updateMatrixWorld(!0);let e1=new t.eW,e2=new t.nd,e3=-3,e5=new t.cE(0,0,0);return{barriers:O,built:eh,plants:ew,apply(e){if("cut"===e.k){let t=new Set(e.cut);for(let e of t){for(let[t,a]of ev.get(e)??[])eV[t].hide(a);ev.delete(e)}eX.hideWhere(e=>t.has((0,em.t)(z,e.x,e.z)))}else if("palm"===e.k){let t=Y.get(e.id);if(!t)return;eI.hide(L.indexOf(t)),eX.hideWhere(e=>e.crown&&.4>Math.hypot(e.x-t.x,e.z-t.z)),e.state>=2&&(eC.hide(L.indexOf(t)),eX.hideWhere(e=>.4>Math.hypot(e.x-t.x,e.z-t.z)),ef.add(t),eQ(t))}else if("hut"===e.k){let t=H.get(e.id);t&&ex(e.id,t,e.state,!0)}else if("prop"===e.k||"stall"===e.k){let a=$.get(e.id);a&&eJ.edit(a,"prop"===e.k?e=>e.scale(e5):e=>e.premultiply(new t.nd().makeTranslation(a.position.x,a.position.y,a.position.z).multiply(new t.nd().makeRotationX(.12)).multiply(new t.nd().makeTranslation(-a.position.x,-a.position.y,-a.position.z))))}},parent:E,dispose:eX.dispose,update(e,t,a,i){if(E.visible=a<245,!E.visible)return;for(let e of(A.visible=a<212,es))e.g.visible=(0,C.I)(e.at,t)<(o?120:170);if(_.visible=S&&(0,C.I)((0,C.t)(z,0,40),t)<(o?149:228),s.value-e3<(o?.114:.045))return;e3=s.value,e1.setFromProjectionMatrix(e2.multiplyMatrices(e.projectionMatrix,e.matrixWorldInverse)),eJ(e,e1,o),e0(e,e1,o);let r=(o?.55:1)*i;eW.forEach((t,a)=>t(e1,e,[145,145,72,195,54,42,31][a]*r)),eX.update(e1,e,i)}}}(this.sea,e,this.data,this.clock,this.low,this.wind,this.sim.field?.clearing??this.sim.field?.glade,{list:i.scars?.[e.id]??[],mask:i.scars?.[(0,em.F)(e.id)]??[]},i.roam&&!this.sim.field?(0,eV.J)(e.id):void 0);for(let t of(this.biomes.set(e.id,a),this.courtFx&&this.sim.field?.clearing&&(0,C.I)(e,this.sim.field.clearing)<Math.max(e.rx,e.rz)&&a.barriers.push(...this.courtFx.barriers),a.built))this.effects.debris(t)}}let s=this.biomes.get(e.id);if(a.barriers=s?.barriers??[],a.islandId=e.id,a.world.plants=s?.plants??e1,a.world.events.length)for(let e of a.world.events.splice(0))this.biomes.get(e.island)?.apply(e),"cut"!==e.k&&this.effects.debris(e)}this.camera(e),this.illumination(e),a.below||(this.terrain.update(i,a.night,this.eye),this.channels(a),this.ecology(a),this.reef(a),ek.hero.set(i.x,a.y,i.z,a.sailing||a.swimming?0:1.2)),a.below||this.biomes.forEach((e,t)=>{let a=C.h[t];e.update(this.eye,i,(0,C.I)(i,a)-Math.max(a.rx,a.rz),"Cinematic"===this.quality?1.38:"Performance"===this.quality?.78:1)}),this.cast(a,e,this.terrain.keels),this.terrain.wake.sample(a.time,i.x,i.z,a.sailing?a.speed:0,()=>{this._wakeBoats.length=0;let e=a.combat.live;for(let t=0;t<e.length;t++)e[t].boat&&this._wakeBoats.push(e[t]);return this._wakeBoats},a.traffic.vessels),this.courtFx?.update(this.t),this.effects.tick(a,e),this.beams.sync(a.groundItems)}project(e,t){let a=this.ray.set(e.x,t,e.z).project(this.eye);return{x:(a.x+1)*.5,y:(1-a.y)*.5,visible:a.z>-1&&a.z<1&&.97>Math.abs(a.x)&&.95>Math.abs(a.y),d:Math.round((0,C.I)(e,this.sim.j))}}display(){let e=this.sim,t=e.j,a=e.combat,i=(0,D.B)(t),s={fps:this.fps,labels:[]};if(i){let t=e.task?.kind;s.marker=this.project(i,e.drowning?-2.44:e.field?.goal?.depth&&e.field.goal.depth<0?e.field.goal.depth:"dive"===t&&e.diving?-2.14:Math.max(.01,e.floor(i))+("talk"===t?2.34:"collect"===t?1.51:2.06))}for(let t of a.live){let a=this.project(t,Math.max(-.14,e.floor(t))+(0,M.N)(t));a.visible&&s.labels.push({...a,...(0,M.A)(e,t),danger:!0,health:t.hp/t.max,warning:t.wind>0,heavy:t.heavy,poise:(0,C.O)(t.poise/(t.boss||t.unique?100:60)),stunned:t.staggered>0})}for(let{m:t,plate:a}of(0,M.I)(e)){let i=this.project(t,Math.max(-.14,e.floor(t))+(0,M.N)(t));i.visible&&s.labels.push({...i,...a,danger:!1})}if(a.vision>0)for(let t of e.nearby){let e=this.project(t,t.y+1.51);e.visible&&e.d>3&&s.labels.push({...e,name:t.name,danger:!1})}this.callback.frame(s),this.lastUI=performance.now()}tick=e=>{if(this.destroyed||(this.id=requestAnimationFrame(this.tick),(this.w!==(this._cw||this.canvas.clientWidth)||this.h!==(this._ch||this.canvas.clientHeight)||this.sim.settings.quality!==this.quality)&&(this.adaptive=1,this.resize(),this.sim.paused&&this.renderFrame()),this.sim.paused))return;let t=this.previous?(0,C.O)((e-this.previous)/1e3,.001,this.low?.29:.097):.016;this.previous=e,this.ticks++,e-this.windowAt>2400&&(this.fps=Math.floor(1e3*this.ticks/(e-this.windowAt)),this.ticks=0,this.windowAt=e,!this.low&&"Cinematic"!==this.quality&&this.fps<20&&this.adaptive>.72&&(this.adaptive*=.9,this.resize())),this.low&&"Balanced"===this.quality&&!!(this.sim.speed>.04||this.sim.inBattle||this.sim.input.x||this.sim.input.z||this.sim.input.spin||this.sim.input.pitch||this.sim.input.keys.size)===this.idle&&(this.idle||this.sim.time-this.sim.recentMove>.85)&&(this.idle=!this.idle,this.resize()),this.sim.input.tick();let a=this.sim.settings.motion?Math.min(t,this.sim.combat.impact):0;this.sim.combat.impact=Math.max(0,this.sim.combat.impact-t);let i=(t-.82*a)*(this.sim.combat.slow>0&&this.sim.settings.motion?.58:1);for(;i>1e-5&&!this.sim.paused;){let e=Math.min(.01667,i);this.sim.update(e),this.sim.input.clean(),i-=e}let s=this.sim;S.sound.environment(s.diving?"submerged":s.below?"underground":s.atSea?"crossing":0===s.j.mission&&0===s.location?"festival":"grove",s.weather),S.sound.situation(!0,this.sim.inBattle),this.updateScene(t),this.renderFrame(),(e-this.lastUI>45||this.sim.paused)&&this.display()};dispose(){if(this.destroyed)return;for(let e of(this.destroyed=!0,this._ro?.disconnect(),this._ro=null,this.cancel.abort(),cancelAnimationFrame(this.id),this.sim.input.dispose(),this.biomes.values()))e.dispose();this.composer?.dispose(),this.envRT?.dispose(),this.pmrem.dispose(),S.sound.situation(!1);let e=new Set;this.scene.traverse(a=>{(a instanceof t.kE||a instanceof t.sy||a instanceof t.r$||a instanceof t.DL)&&(a.geometry&&!a.geometry.userData?.sharedAsset&&a.geometry.dispose(),Array.isArray(a.material)?a.material.forEach(t=>{t.userData?.sharedAsset||e.add(t)}):a.material&&!a.material.userData?.sharedAsset&&e.add(a.material),a instanceof t.YJ&&!a.userData?.sharedAsset&&a.dispose(),a instanceof t.mN&&!a.userData?.sharedAsset&&a.skeleton.dispose())}),e.forEach(e=>e.dispose()),this.terrain.depth.userData?.sharedAsset||this.terrain.depth.dispose(),this.sun.shadow.dispose(),this.gl.dispose()}}],86463)}]);