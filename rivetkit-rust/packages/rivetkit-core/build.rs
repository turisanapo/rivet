use std::env;
use std::fs;
use std::path::Path;

use anyhow::Result;
use fs_extra::dir;

// Stages frontend/dist/inspector-ui/ into $OUT_DIR/inspector-ui/ so the
// inspector handler can embed it via include_dir!. Falls back to an empty
// directory when the frontend has not been built yet, so a missing bundle
// degrades to 404 at runtime instead of a compile error.
fn main() -> Result<()> {
	let manifest_dir = env::var("CARGO_MANIFEST_DIR")?;
	let out_dir = env::var("OUT_DIR")?;
	let staged = Path::new(&out_dir).join("inspector-ui");
	let source = Path::new(&manifest_dir).join("../../../frontend/dist/inspector-ui");

	println!("cargo:rerun-if-changed={}", source.display());

	if staged.exists() {
		fs::remove_dir_all(&staged)?;
	}
	fs::create_dir_all(&staged)?;

	if source.exists() && source.is_dir() {
		let mut opts = dir::CopyOptions::new();
		opts.content_only = true;
		opts.overwrite = true;
		dir::copy(&source, &staged, &opts)
			.expect("failed to copy frontend/dist/inspector-ui into OUT_DIR");
	} else {
		// Placeholder so include_dir! has something to embed even when the
		// frontend has not been built yet.
		fs::write(staged.join(".empty"), b"")?;
	}

	Ok(())
}
