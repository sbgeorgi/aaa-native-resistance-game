//! A small, fast runtime for a Python subset: the language asset scripts are written in.
//! `Vm::new`, then `add_module` for native functions, then `run_file`. See `value.rs` for the types native code uses.
#[macro_use]
mod value;
mod alloc;
mod builtins;
mod code;
mod complex;
mod fmt;
pub mod libm;
#[allow(non_upper_case_globals)] // matched symbols keep the spelling of scripts
mod methods;
mod ops;
mod parse;
mod re;
mod stdlib;
mod vm;
pub use alloc::Pool;
pub use complex::Complex;
pub use fmt::{float_repr, slice_range};
pub use value::*;
pub use vm::{with_stack, Limits, Stop, Vm};

/// Parse and compile a script without running it; `file` is what errors show.
pub fn check(file: &str, text: &str) -> Res<()> {
    let src = std::rc::Rc::new(Source { file: file.into(), text: text.into() });
    let vm = Vm::new(Limits::default());
    code::compile(&src, &parse::parse(&src)?, &std::rc::Rc::new(Module::new("check")), &vm.builtins)?;
    Ok(())
}
