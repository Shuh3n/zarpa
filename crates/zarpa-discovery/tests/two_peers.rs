use std::time::{Duration, Instant};
use zarpa_discovery::{Announcement, Discovery};

fn wait_for(d: &Discovery, id: &str, present: bool, secs: u64) -> bool {
    let end = Instant::now() + Duration::from_secs(secs);
    while Instant::now() < end {
        if d.peers().iter().any(|p| p.id == id) == present {
            return true;
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    false
}

#[test]
#[ignore = "needs multicast on the local network"]
fn two_instances_see_each_other_and_removal() {
    let a = Discovery::start(
        Announcement {
            id: "aaaa1111-test".into(),
            name: "PC A".into(),
            port: 4101,
        },
        || {},
    )
    .unwrap();
    let b = Discovery::start(
        Announcement {
            id: "bbbb2222-test".into(),
            name: "PC B".into(),
            port: 4102,
        },
        || {},
    )
    .unwrap();

    assert!(wait_for(&a, "bbbb2222-test", true, 10), "A never saw B");
    assert!(wait_for(&b, "aaaa1111-test", true, 10), "B never saw A");
    assert!(
        a.peers().iter().all(|p| p.id != "aaaa1111-test"),
        "A listed itself"
    );
    let seen = a
        .peers()
        .into_iter()
        .find(|p| p.id == "bbbb2222-test")
        .unwrap();
    assert_eq!((seen.name.as_str(), seen.port), ("PC B", 4102));

    b.stop();
    assert!(
        wait_for(&a, "bbbb2222-test", false, 10),
        "A never saw B leave"
    );
}
