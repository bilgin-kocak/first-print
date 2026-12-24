use super::*;

/// Answers like the live oracle did for Q3 2026: 3.4% first, 4.3% second.
#[contract]
struct MockOracle;

#[contractimpl]
impl MockOracle {
    pub fn resolve(env: Env, series: Symbol, period: u32, policy: Policy) -> Resolution {
        assert_eq!(series, Symbol::new(&env, "US_REAL_GDP_SAAR"));
        match (period, policy) {
            (20263, Policy::FirstPrint) => Resolution::Ready(34, symbol_short!("ADV"), 1),
            (20263, Policy::Label(l)) if l == symbol_short!("SECOND") => {
                Resolution::Ready(43, l, 2)
            }
            (20254, Policy::Label(_)) => Resolution::Unavailable,
            (20202, _) => Resolution::Ready(-329, symbol_short!("ADV"), 1),
            _ => Resolution::Pending,
        }
    }
}

fn coupon<'a>(env: &Env, period: u32, policy: Policy) -> CouponClient<'a> {
    let terms = Terms {
        oracle: env.register(MockOracle, ()),
        period,
        policy,
        base_bps: 200,
    };
    CouponClient::new(env, &env.register(Coupon, (terms,)))
}

#[test]
fn the_policy_fixed_at_issue_decides_the_coupon() {
    let env = Env::default();
    let second = Policy::Label(symbol_short!("SECOND"));
    assert_eq!(coupon(&env, 20263, Policy::FirstPrint).coupon_bps(), 540);
    assert_eq!(coupon(&env, 20263, second).coupon_bps(), 630);
}

#[test]
fn a_contraction_floors_the_coupon_at_zero() {
    let env = Env::default();
    assert_eq!(coupon(&env, 20202, Policy::FirstPrint).coupon_bps(), 0);
}

#[test]
fn no_final_answer_is_an_error_not_a_guess() {
    let env = Env::default();
    let third = Policy::Label(symbol_short!("THIRD"));
    assert_eq!(
        coupon(&env, 20263, third.clone()).try_coupon_bps(),
        Err(Ok(Error::NotFinalYet))
    );
    assert_eq!(
        coupon(&env, 20254, third).try_coupon_bps(),
        Err(Ok(Error::ReleaseCancelled))
    );
}
