// simulation.js

const CONSTANTS = {
    PRICE_PER_PULL_RMB: 1.824,
    JINZHU_PER_PULL: 160,
    PRICE_MONTHLY_CARD_BOTH: 98,
    PRICE_YI_XIANG_FENG: 50,
    PRICE_BATTLE_PASS: 168,
    INCOME_MONTHLY_TOTAL: 8180,
    INCOME_YXF: 4800,
    INCOME_BP_JINZHU: 1680,
    INCOME_BP_SEAL: 2,
    INCOME_BP_FRAG: 3500,
    FREE_TICKETS_VER: 85,
    FREE_SEALS_VER: 4,
    PROB_BASE: 0.002,
    PITY_SOFT: 46,
    PITY_HARD: 60,
    RATE_UP: 0.5,
    LADDER_REWARDS: {
        10:  {type: "ticket", amount: 1},
        30:  {type: "ticket", amount: 2},
        60:  {type: "ticket", amount: 3},
        90:  {type: "ticket", amount: 5},
        120: {type: "seal",   amount: 1},
        160: {type: "ticket", amount: 10},
        200: {type: "fragment", amount: 5000},
    }
};

const PROB_INCREMENT = (1.0 - CONSTANTS.PROB_BASE) / (CONSTANTS.PITY_HARD - CONSTANTS.PITY_SOFT + 1);

class SimulationEngine {
    constructor(config) {
        this.config = config; 
    }

    run(initial) {
        let jinzhu = initial.jinzhu;
        let tickets = initial.tickets;
        let fragments = initial.fragments;
        let seals = 0;
        let monthly_days = 0;
        let total_money = 0;

        let stats = {
            pulls_total: 0,
            tickets_gained: 0,
            heroes_total: 0,
            heroes_up: 0,
            wai_count: 0,
            sprint_count: 0,
            pad_count: 0
        };

        let pity_counter = 0;
        let is_guaranteed = false;
        let bp_bought_count = 0;
        let ups_obtained = 0;

        const prob_inc = (1.0 - CONSTANTS.PROB_BASE) / (CONSTANTS.PITY_HARD - CONSTANTS.PITY_SOFT + 1);

        for (let v = 0; v < 13; v++) {
            if (this.config.buy_yxf) {
                total_money += CONSTANTS.PRICE_YI_XIANG_FENG;
                jinzhu += CONSTANTS.INCOME_YXF;
            }

            let buy_bp = false;
            if (this.config.bp_policy === "all") buy_bp = true;
            else if (this.config.bp_policy === "limit" && bp_bought_count < this.config.bp_limit) buy_bp = true;
            
            if (buy_bp) {
                total_money += CONSTANTS.PRICE_BATTLE_PASS;
                jinzhu += CONSTANTS.INCOME_BP_JINZHU;
                seals += CONSTANTS.INCOME_BP_SEAL;
                fragments += CONSTANTS.INCOME_BP_FRAG;
                bp_bought_count++;
            }

            tickets += CONSTANTS.FREE_TICKETS_VER;
            seals += CONSTANTS.FREE_SEALS_VER;
            stats.tickets_gained += CONSTANTS.FREE_TICKETS_VER;

            for (let p = 0; p < 2; p++) {
                let pool_pulls = 0; 
                
                if (this.config.buy_monthly) {
                    if (monthly_days < 14) {
                        total_money += CONSTANTS.PRICE_MONTHLY_CARD_BOTH;
                        monthly_days += 30;
                    }
                    let days = Math.min(14, monthly_days);
                    monthly_days -= days;
                    jinzhu += Math.floor(CONSTANTS.INCOME_MONTHLY_TOTAL / 30 * days);
                }

                let got_up = false;
                let committed_pulls = 0;

                const try_pull_10 = () => {
                    let t_need = 10;
                    let t_have = tickets;
                    
                    if (t_have >= t_need) {
                        tickets -= 10;
                    } else {
                        tickets = 0;
                        let t_missing = 10 - t_have;
                        let j_needed = t_missing * CONSTANTS.JINZHU_PER_PULL;
                        if (jinzhu >= j_needed) {
                            jinzhu -= j_needed;
                        } else {
                            return false; 
                        }
                    }

                    committed_pulls += 10;
                    stats.pulls_total += 10;

                    for(let i=0; i<10; i++) {
                        pity_counter++;
                        pool_pulls++;
                        
                        let prob = CONSTANTS.PROB_BASE;
                        if (pity_counter >= CONSTANTS.PITY_SOFT) {
                            prob = CONSTANTS.PROB_BASE + (pity_counter - CONSTANTS.PITY_SOFT + 1) * prob_inc;
                            if (pity_counter >= CONSTANTS.PITY_HARD) prob = 1.0;
                        }

                        if (Math.random() < prob) {
                            pity_counter = 0;
                            stats.heroes_total++;
                            
                            if (is_guaranteed) {
                                stats.heroes_up++;
                                is_guaranteed = false;
                                return "up"; 
                            } else {
                                if (Math.random() < CONSTANTS.RATE_UP) {
                                    stats.heroes_up++;
                                    is_guaranteed = false;
                                    return "up";
                                } else {
                                    stats.wai_count++;
                                    is_guaranteed = true;
                                    return "standard";
                                }
                            }
                        }
                    }
                    return "none";
                };

                // 1. 正常抽
                let loop_safety = 0;
                while (!got_up) {
                    loop_safety++;
                    if (loop_safety > 200) break; 

                    let res = try_pull_10();
                    if (res === false) break;
                    if (res === "up") got_up = true;
                    check_ladder();
                }

                // 2. 垫池
                if (this.config.padding && got_up) {
                    let target = 0;
                    if (committed_pulls >= 50 && committed_pulls < 60) target = 60;
                    else if (committed_pulls >= 80 && committed_pulls < 90) target = 90;
                    
                    if (target > 0) {
                        let res = try_pull_10();
                        if (res !== false) {
                            stats.pad_count++;
                            check_ladder();
                        }
                    }
                }

                // 3. 冲刺
                if (this.config.sprint) {
                    let sprint_thresh = 100;
                    if (jinzhu > 80000) sprint_thresh = 90;
                    if (jinzhu > 100000) sprint_thresh = 60;

                    if (jinzhu > 50000 && committed_pulls >= sprint_thresh) {
                        let sprint_safety = 0;
                        while (committed_pulls < 200) {
                            sprint_safety++;
                            if (sprint_safety > 50) break;

                            let res = try_pull_10();
                            if (res === false) break;
                            check_ladder();
                        }
                        if (committed_pulls >= 200) stats.sprint_count++;
                    }
                }

                function check_ladder() {
                    const prev = committed_pulls - 10;
                    const curr = committed_pulls;
                    const check = (t, type, amt) => {
                        if (prev < t && curr >= t) {
                            if (type === 'ticket') { tickets += amt; stats.tickets_gained += amt; }
                            if (type === 'seal') seals += amt;
                            if (type === 'fragment') fragments += amt;
                        }
                    };
                    check(10, 'ticket', 1);
                    check(30, 'ticket', 2);
                    check(60, 'ticket', 3);
                    check(90, 'ticket', 5);
                    check(120, 'seal', 1);
                    check(160, 'ticket', 10);
                    check(200, 'fragment', 5000);
                }
                
                if (got_up) ups_obtained++;
            }
        }

        return {
            money: total_money,
            final_jinzhu: jinzhu,
            final_tickets: tickets,
            final_fragments: fragments,
            final_seals: seals,
            monthly_days: monthly_days,
            stats: stats,
            ups: ups_obtained
        };
    }
}

const TIERS = [
    { key: "tier0", name: "Tier 0 (零氪)", buy_monthly: false, buy_yxf: false, bp_policy: "none" },
    { key: "tier1", name: "Tier 1 (双月卡)", buy_monthly: true,  buy_yxf: false, bp_policy: "none" },
    { key: "tier2", name: "Tier 2 (月卡+义相逢)", buy_monthly: true,  buy_yxf: true,  bp_policy: "none" },
    { key: "tier3", name: "Tier 3 (3战令)", buy_monthly: true,  buy_yxf: true,  bp_policy: "limit", bp_limit: 3 },
    { key: "tier4", name: "Tier 4 (10战令)", buy_monthly: true,  buy_yxf: true,  bp_policy: "limit", bp_limit: 10 },
    { key: "tier5", name: "Tier 5 (全战令)", buy_monthly: true,  buy_yxf: true,  bp_policy: "all" },
];

async function runAnalysis() {
    const btn = document.getElementById("run_btn");
    const loading = document.getElementById("loading");
    const progContainer = document.getElementById("progress_container");
    const progBar = document.getElementById("progress_bar");
    const container = document.getElementById("result_container");
    const placeholder = document.getElementById("placeholder");

    btn.disabled = true;
    loading.style.display = "block";
    progContainer.style.display = "block";
    container.style.display = "none";
    placeholder.style.display = "none";
    progBar.style.width = "0%";

    const init_jinzhu = parseInt(document.getElementById("init_jinzhu").value) || 0;
    const init_tickets = parseInt(document.getElementById("init_tickets").value) || 0;
    const init_fragments = parseInt(document.getElementById("init_fragments").value) || 0;

    const SIM_COUNT = 2000; 
    const BATCH_SIZE = 50; 
    const TOTAL_BATCHES = Math.ceil(SIM_COUNT / BATCH_SIZE);
    
    let results = [];
    let total_progress = 0;
    const total_steps = TIERS.length * TOTAL_BATCHES;

    for (let tier of TIERS) {
        loading.innerText = `正在推演 ${tier.name}...`;
        
        let sum_money = 0, sum_frag = 0, sum_asset_jinzhu = 0;
        let sum_stats = { pulls:0, tickets_gained:0, heroes:0, wai:0, seal:0, final_j:0, final_t:0, sprints:0 };
        let success_count = 0;

        const config = { ...tier, padding: true, sprint: true };
        const engine = new SimulationEngine(config);

        for (let b = 0; b < TOTAL_BATCHES; b++) {
            await new Promise(r => setTimeout(r, 10));

            const start = b * BATCH_SIZE;
            const end = Math.min(start + BATCH_SIZE, SIM_COUNT);
            
            for(let i = start; i < end; i++) {
                const res = engine.run({
                    jinzhu: init_jinzhu, tickets: init_tickets, fragments: init_fragments
                });

                sum_money += res.money;
                sum_frag += res.final_fragments;
                
                // 资产折算 (折合金铢)
                const jinzhu_equiv = res.final_jinzhu + (res.final_tickets * CONSTANTS.JINZHU_PER_PULL);
                const monthly_jinzhu_equiv = Math.floor(res.monthly_days / 30 * CONSTANTS.INCOME_MONTHLY_TOTAL);
                sum_asset_jinzhu += (jinzhu_equiv + monthly_jinzhu_equiv);

                if (res.ups >= 26) success_count++;

                sum_stats.pulls += res.stats.pulls_total;
                sum_stats.tickets_gained += res.stats.tickets_gained;
                sum_stats.heroes += res.stats.heroes_total;
                sum_stats.wai += res.stats.wai_count;
                sum_stats.seal += res.final_seals;
                sum_stats.final_j += res.final_jinzhu;
                sum_stats.final_t += res.final_tickets;
                sum_stats.sprints += res.stats.sprint_count;
            }
            
            total_progress++;
            progBar.style.width = `${(total_progress / total_steps) * 100}%`;
        }

        results.push({
            info: tier,
            avg_money: sum_money / SIM_COUNT,
            avg_frag: sum_frag / SIM_COUNT,
            avg_asset_jinzhu: sum_asset_jinzhu / SIM_COUNT,
            success_rate: (success_count / SIM_COUNT) * 100,
            details: {
                pulls: Math.round(sum_stats.pulls / SIM_COUNT),
                tickets_gained: Math.round(sum_stats.tickets_gained / SIM_COUNT),
                heroes: (sum_stats.heroes / SIM_COUNT).toFixed(1),
                wai: (sum_stats.wai / SIM_COUNT).toFixed(1),
                seal: (sum_stats.seal / SIM_COUNT).toFixed(1),
                final_j: Math.round(sum_stats.final_j / SIM_COUNT),
                final_t: (sum_stats.final_t / SIM_COUNT).toFixed(1),
                sprints: (sum_stats.sprints / SIM_COUNT).toFixed(1)
            }
        });
    }

    const tbody = document.querySelector("#comprehensive_table tbody");
    tbody.innerHTML = "";
    
    results.forEach((r, idx) => {
        const tr = document.createElement("tr");
        if (idx === 3) tr.classList.add("winner");
        
        const total_exclusive = (r.avg_frag / 5000);
        const sprint_count = parseFloat(r.details.sprints);
        const exchange_count = Math.max(0, total_exclusive - sprint_count);
        
        const hero_desc = `${r.details.heroes} / ${r.details.wai}`;
        const cost_monthly = Math.round(r.avg_money / 12);

        tr.innerHTML = `
            <td>${r.info.name}</td>
            <td>${Math.round(r.avg_money)} / ${cost_monthly}</td>
            <td style="color:${r.success_rate > 99 ? '#059669' : '#ef4444'}">${r.success_rate.toFixed(1)}%</td>
            
            <td><strong>${total_exclusive.toFixed(1)}</strong></td>
            <td>${sprint_count.toFixed(1)}</td>
            <td>${exchange_count.toFixed(1)}</td>
            
            <td>${r.details.pulls}</td>
            <td>${hero_desc}</td>
            <td>${r.details.seal}</td>
            <td>${Math.round(r.avg_asset_jinzhu)}</td>
        `;
        tbody.appendChild(tr);
    });

    loading.style.display = "none";
    progContainer.style.display = "none";
    container.style.display = "block";
    btn.disabled = false;
}