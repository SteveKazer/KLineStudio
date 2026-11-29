// Release builds must not drag a console window along on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    kline_studio_lib::run()
}
