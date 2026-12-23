//! The C library functions CPython and numpy call. Rust's windows-gnu toolchain links mingw's own versions, which differ in the last
//! bit on some inputs; these come from ucrtbase.dll like CPython's, so scripts and random streams match it exactly.
//! Looked up at run time: import by name needs dlltool, which this toolchain does not put on the path.
#[cfg(windows)]
fn find(name: &'static std::ffi::CStr) -> Option<*const ()> {
    extern "system" {
        fn LoadLibraryA(name: *const std::ffi::c_char) -> *mut ();
        fn GetProcAddress(lib: *mut (), name: *const std::ffi::c_char) -> *const ();
    }
    // SAFETY: both names are NUL-terminated; ucrtbase.dll is a system library that stays loaded
    let f = unsafe { let lib = LoadLibraryA(c"ucrtbase.dll".as_ptr()); if lib.is_null() { return None; } GetProcAddress(lib, name.as_ptr()) };
    (!f.is_null()).then_some(f)
}
macro_rules! libm { ($($name:ident($($a:ident),*) $std:ident;)*) => { $(
    #[doc = concat!("C's `", stringify!($name), "`, bit-equal to CPython's")]
    pub fn $name($($a: f64),*) -> f64 {
        #[cfg(windows)] {
            type F = extern "C" fn($(libm!(@f64 $a)),*) -> f64;
            static F: std::sync::OnceLock<Option<F>> = std::sync::OnceLock::new();
            // SAFETY: ucrtbase exports this name with exactly this C signature
            let f = F.get_or_init(|| { let n = std::ffi::CStr::from_bytes_with_nul(concat!(stringify!($name), "\0").as_bytes()).ok()?; find(n).map(|f| unsafe { std::mem::transmute::<*const (), F>(f) }) });
            if let Some(f) = f { return f($($a),*); }
        }
        f64::$std($($a),*)
    } )* };
    (@f64 $a:ident) => { f64 };
}
libm! {
    sin(x) sin; cos(x) cos; tan(x) tan; asin(x) asin; acos(x) acos; atan(x) atan; sinh(x) sinh; cosh(x) cosh; tanh(x) tanh; asinh(x) asinh; acosh(x) acosh; atanh(x) atanh;
    exp(x) exp; exp2(x) exp2; expm1(x) exp_m1; log(x) ln; log2(x) log2; log10(x) log10; log1p(x) ln_1p; cbrt(x) cbrt; pow(x, y) powf; atan2(y, x) atan2;
}
