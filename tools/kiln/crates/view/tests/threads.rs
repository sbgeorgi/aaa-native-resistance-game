//! Same input, same bytes, on one thread and on many. A file of its own: the worker pool is made once per process.
use base::{v3, Dom, Mesh};
use gltf::{Geo, Node, Prim, Scene};
use view::*;

#[test]
fn pictures_do_not_depend_on_the_thread_count() {
    let mut m = Mesh::default();
    for i in 0..60 {
        let (s, c) = (i as f32).sin_cos();
        let p = v3(s, (i % 9) as f32 * 0.2 - 0.8, c * 0.6);
        m.pos.extend([p, p + v3(0.4, 0.0, 0.1), p + v3(0.1, 0.35, -0.1)]);
        m.tri.push([i * 3, i * 3 + 1, i * 3 + 2]);
    }
    m.set("uv", Dom::Vert, 2, [0.0, 0.0, 1.0, 0.0, 0.0, 1.0].repeat(60));
    let s = Scene {
        meshes: vec![Geo { prims: vec![Prim { mesh: m, material: None }], ..Default::default() }],
        nodes: vec![Node { mesh: Some(0), ..Default::default() }],
        ..Default::default()
    };
    let draw = |threads: usize| {
        base::par::set_threads(threads);
        let l = Loaded::new(&s).unwrap();
        let st = Stage::new(&[Item::new(&l)]).unwrap();
        let cam = Cam::view(&st, View::Hero, 0.0, 1.0);
        let k = Scenery::new(Look::preset("day").unwrap());
        st.render(&cam, &k, Mode::Lit, 200, 200, 8).unwrap().px
    };
    assert!(draw(1) == draw(7));
}
