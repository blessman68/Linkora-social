use linkora_contracts::{LinkoraContract, LinkoraContractClient};
use soroban_sdk::{
    contract, contractimpl, symbol_short,
    testutils::{Address as _, Ledger},
    vec, Address, Env,
};

#[contract]
struct ControlledToken;

#[contractimpl]
impl ControlledToken {
    pub fn fund(env: Env, owner: Address, amount: i128) {
        env.storage().instance().set(&owner, &amount);
    }

    pub fn reject(env: Env, enabled: bool) {
        env.storage()
            .instance()
            .set(&symbol_short!("reject"), &enabled);
    }

    pub fn balance(env: Env, owner: Address) -> i128 {
        env.storage().instance().get(&owner).unwrap_or(0)
    }

    pub fn transfer(env: Env, from: Address, to: Address, amount: i128) {
        from.require_auth();
        let available = Self::balance(env.clone(), from.clone());
        assert!(amount > 0 && available >= amount);
        let received = Self::balance(env.clone(), to.clone()) + amount;
        let store = env.storage().instance();
        store.set(&from, &(available - amount));
        store.set(&to, &received);
        // Reject after both writes to exercise nested rollback.
        assert!(!store
            .get::<_, bool>(&symbol_short!("reject"))
            .unwrap_or(false));
    }
}

fn run_transfers(retry: bool) -> [(i128, i128, i128); 2] {
    let env = Env::default();
    env.ledger().with_mut(|ledger| ledger.sequence_number = 100);
    env.mock_all_auths();
    let contract = env.register(LinkoraContract, ());
    let client = LinkoraContractClient::new(&env, &contract);
    let admin = Address::generate(&env);
    client.initialize(&admin, &Address::generate(&env), &0);
    let token_id = env.register(ControlledToken, ());
    let token = ControlledTokenClient::new(&env, &token_id);
    let depositor = Address::generate(&env);
    token.fund(&depositor, &100);
    let pool = symbol_short!("retry");
    let signers = vec![&env, admin.clone()];
    client.create_pool(&admin, &pool, &token_id, &signers, &1);

    let balances = || {
        (
            token.balance(&depositor),
            token.balance(&contract),
            client.get_pool(&pool).unwrap().balance,
        )
    };
    assert_eq!(balances(), (100, 0, 0));
    if retry {
        token.reject(&true);
        assert!(client
            .try_pool_deposit(&depositor, &pool, &token_id, &60)
            .is_err());
        assert_eq!(balances(), (100, 0, 0));
        token.reject(&false);
    }
    // No ledger advance: a rejected deposit must not start the cooldown.
    client.pool_deposit(&depositor, &pool, &token_id, &60);
    let deposited = balances();
    assert_eq!(deposited, (40, 60, 60));

    if retry {
        token.reject(&true);
        assert!(client
            .try_pool_withdraw(&signers, &pool, &20, &depositor)
            .is_err());
        assert_eq!(balances(), deposited);
        token.reject(&false);
    }
    client.pool_withdraw(&signers, &pool, &20, &depositor);
    let withdrawn = balances();
    assert_eq!(withdrawn, (60, 40, 40));
    [deposited, withdrawn]
}

#[test]
fn rejected_transfers_then_retries_match_single_successes() {
    let control = run_transfers(false);
    assert_eq!(run_transfers(true), control);
}
