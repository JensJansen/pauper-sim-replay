import { useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import Header from '../Header'
import Term from '../components/Term'
import Curve from '../components/Curve'
import { ArchDown, ArchNode, Callout, Card, DataTable, Drill, FlowRow, MergeConnector } from '../components/ui'
import '../components/ui.css'
import './methodology.css'

const TOC = [
  ['overview', 'Overview'], ['game', 'The Game'], ['league', 'Self-Play League'], ['model', 'Model'], ['actions', 'Action Space'],
  ['reward', 'Reward'], ['ppo', 'PPO'], ['mulligan', 'Mulligan Net'], ['validation', 'Validation'],
  ['config', 'Config & Checkpoints'], ['experiments', 'Experiments'],
]

const hill = (x, c, p) => (x <= 0 ? 0 : x ** p / (x ** p + c ** p))
const kFmt = v => `${v / 1000}k`

function Overview() {
  return (
    <section id="overview">
      <h1 className="title">How this agent is trained</h1>
      <p className="lede">
        A rules-faithful Magic engine, four pauper decks, and one loop: play games against
        varied opponents, turn the outcome into a policy-gradient update, and
        measure the frozen snapshots afterwards against each other and against fixed probes.
      </p>

      <h3 className="sub">Two loops, two timescales</h3>
      <FlowRow label="Per-decision — every decision with more than one legal action" items={[
        { t: 'Game State', d: "the engine's live board, both seats" },
        { t: 'Observation Encoding', d: 'visible cards → token set + scalar globals' },
        { t: 'Policy / Value Net', d: 'per-deck encoder + trunk + GRU' },
        { t: 'Sample Action', d: 'masked to legal moves only' },
        { t: 'Engine Step', d: 'applied, reward attributed' },
      ]} />
      <div className="flow-loop">↻ loops back to Game State until the game ends</div>

      <FlowRow label="Training — every iteration / every 192 games per deck / after the run" items={[
        { t: 'Collect Episodes', d: <>rollouts vs a <Term k="pfsp">PFSP</Term>-sampled opponent</> },
        { t: <><Term k="ppo">PPO</Term> Update</>, d: 'clipped policy-gradient step' },
        { t: 'League Snapshot', d: 'freeze into the opponent pool; every snapshot is kept' },
        { t: 'Evaluation', d: 'offline, after the run: matched-age head-to-heads, quality probes, policy movement (in-run checks only under the pipeline)' },
      ]} />

      <p className="intro" style={{ marginTop: 22 }}>
        Jump to a stage: the game → league structure → model architecture → action space → reward → PPO → mulligan net →
        validation → config/checkpoints → experiments.
      </p>
    </section>
  )
}

const AUTHORIZED = [
  ['D-41', 'Mana abilities are legal while a non-payment resolution decision is pending in the active player\'s main phase (605.3a allows them only with priority or during a payment).'],
  ['D-51', 'Cast Down may target a legendary creature: supertypes aren\'t modeled. No legendary card is in the pool, so no game can see it.'],
  ['D-62', 'A target that becomes illegal other than by leaving the battlefield still counts as legal on resolution (608.2b). No card in the pool can do that to a target.'],
  ['D-63', 'Scry puts the cards sent to the bottom there in a random order, not one the player picks; which cards, and how many, stay the player\'s choice.'],
  ['D-71', 'Hybrid costs are played as one colour (Slippery Bogle, Abandon Attachments, Burning-Tree Emissary).'],
  ['D-73', 'The game ends as soon as the effect that took a life total to 0 has finished resolving, not at the next state-based check (704.5a): a life total cannot recover above 0 first, and the first player to reach 0 loses unless the same effect also takes the other player to 0 (a draw).'],
  ['D-75', 'Floating mana with nothing to pay for is legal only in the active player\'s own main phase, not whenever the player has priority. Paying for a spell or ability still taps for mana in any phase.'],
  ['D-76', 'Blockers are declared one creature at a time, with no undo: a committed blocker stays committed until blocking is done.'],
  ['D-77', 'During a payment, a mana ability is offered only if the payment can still be finished afterwards; real Magic lets a player tap for the wrong colour and rewinds the illegal payment.'],
  ['D-80', 'An attacker blocked by several creatures gives each blocker at most lethal damage until every blocker has it, so it kills every blocker its power can reach; real Magic lets its controller divide the damage freely (510.1c), even leaving a blocker alive. A trampler\'s excess always goes to the player, and a non-trampler\'s leftover onto the last blocker. Authorized for now.'],
  ['D-81', '+1/+1 and −1/−1 counters on one permanent are not removed in pairs (122.3). No card in the pool puts both kinds on a permanent.'],
  ['I-05', 'Drawing from an empty library loses at once, mid-effect — more than authorized: the engine\'s law by owner ruling, not to be revisited.'],
]

const UNAUTHORIZED = [
  ['D-72', 'The agent never sees the five cards Lead the Stampede shows its caster, only whether the card on offer is a creature.'],
  ['D-74', 'Combat damage checks the defender\'s life after each part of the step, not once after the whole simultaneous event, so a lifelink blocker\'s gain can come too late.'],
  ['D-78', 'Rooftop Percher gains its 3 life even when every card its trigger targeted has left the graveyard; under 608.2b the ability does not resolve at all, so no life is gained.'],
  ['D-82', 'Saruli Caretaker is not counted as mana when the engine judges whether a cost is payable, so a spell castable only through it is not offered (it can still be tapped by hand first, in its controller\'s main phase). Owner: extremely high risk, to be fixed with extreme caution.'],
]

function Game() {
  return (
    <section id="game">
      <div className="kicker">Stage 0</div>
      <h2>The Game</h2>
      <p className="intro">
        The agents play real two-player Magic: the Gathering on a from-scratch rules engine (the <code>engine/</code>{' '}
        submodule): turn structure, priority, the stack, cast-then-pay costs, combat, triggered and state-based
        actions, and every card's own text. A standing mandate in the repo requires every rules decision to be{' '}
        <b>totally faithful to the real rules</b>, unless the owner has explicitly authorized a simplification for
        that specific case; a confident guess about a rule counts as a bug.
      </p>

      <div className="grid-2">
        <Card title="The four decks">
          <p className="hint" style={{ margin: 0 }}>
            <code>rakdos_madness</code>, <code>dmir_terror</code>, <code>elves</code>, <code>mono_red_rally</code>{' '}
            (<code>small_league.json</code>). The pool holds 11 decks; methodology work runs on these four and expands
            only once an improvement is proven on them (owner, 2026-12-23).
          </p>
        </Card>
        <Card title="Oracle conformance">
          <p className="hint" style={{ margin: 0 }}>
            A per-card suite checks all 141 engine cards (and their tokens) against Scryfall's oracle text. It found
            deviations D-01 to D-71: each is fixed or authorized, except the open D-50 (Land Grant's reveals show the
            opponent nothing), which the planned memory record settles. Later reviews found D-72 and D-74, unauthorized
            deviations (below), and gave the game-end simplification its id, D-73; the owner later ruled D-78 and D-82
            unauthorized too, and D-79 no deviation at all (its id is retired). The record is{' '}
            <code>engine/tests/oracle/REPORT.md</code>.
          </p>
        </Card>
      </div>

      <h3 className="sub">Winning and losing</h3>
      <Card>
        <ul style={{ color: '#b8c0d0', paddingLeft: 20, fontSize: 13, margin: 0 }}>
          <li>A player at 0 life loses. The game ends as soon as the effect that took a life total to 0 has finished: no
            further decision is asked and no further stack item resolves (D-73, an owner-authorized simplification of the
            real state-based-action timing).</li>
          <li><b>Combat damage (D-74, unauthorized):</b> a combat damage step is one simultaneous event, with lifelink's
            gain part of it (510.2, 702.15b), but the engine checks the defender's life after each part of it, so a
            lifelink blocker's gain from the same step (<code>dmir_terror</code>'s Unexpected Fangs) can come after the
            defender has already lost.</li>
          <li>A player who draws from an empty library loses at once, mid-effect (I-05). If two players deck in one
            effect, the first to draw loses.</li>
          <li>If one effect takes both players to 0, the game is a draw.</li>
          <li>A game still running after 120 turns (each player's turn counts) is a timeout.</li>
          <li>A draw or a timeout has no winner: the reward is −1 for both seats, PFSP leaves it out of its tallies, and
            scores count it as described under <a href="#validation">Validation</a>.</li>
        </ul>
      </Card>

      <h3 className="sub">Deviations: authorized and unauthorized</h3>
      <p className="intro">
        An <b>authorized simplification</b> is one the owner approved for that case; it is marked{' '}
        <code>AUTHORIZED SIMPLIFICATION</code> at its code, and a test of the real rule fails by design wherever a card in
        the pool can show it. An{' '}
        <b>unauthorized deviation</b> (owner's definition, 2026-12-24) is known and highly unimpactful, but fixing it
        would make the active agents' training stale; it stays for now, and all of them are fixed together between
        experiments, at a point the owner chooses. Only the owner puts a deviation in that class; any other deviation is
        a bug, fixed when found.
      </p>
      <Card><DataTable head={['Authorized', 'What the engine does']} rows={AUTHORIZED.map(([id, d]) => [<b>{id}</b>, d])} /></Card>
      <Card><DataTable head={['Unauthorized', 'What the engine does']} rows={UNAUTHORIZED.map(([id, d]) => [<b>{id}</b>, d])} /></Card>

      <h3 className="sub">What each player observes today</h3>
      <Card>
        <ul style={{ color: '#b8c0d0', paddingLeft: 20, fontSize: 13, margin: 0 }}>
          <li><b>As cards:</b> its own hand; both players' battlefields, graveyards and exile (impulse-exiled cards
            included: they are face up, 406.3); the stack.</li>
          <li><b>As counts only:</b> the opponent's hand size and both library sizes, plus the other public facts in the
            scalar globals (life, mana pools, mulligans, the initiative, dungeon rooms, …).</li>
          <li><b>Cards a decision shows only its player</b> (the "revealed" holding zone, deciding seat only): a scry's
            or surveil's cards, Ponder's three, a tucked card, the top card Delver of Secrets looks at. Mesmeric Fiend's
            caster sees the opponent's hand for the duration of the pick.</li>
          <li><b>Not shown (D-72, unauthorized):</b> the five cards Lead the Stampede shows its caster; the agent can
            tell only whether the card on offer is a creature.</li>
          <li><b>No memory of past views</b> beyond what the network's recurrent state keeps (see{' '}
            <a href="#model">Model</a>): a revealed card is not shown again once it leaves view. A public record of
            the whole game is the next planned experiment (see <a href="#experiments">Experiments</a>).</li>
        </ul>
      </Card>
    </section>
  )
}

function League() {
  return (
    <section id="league">
      <div className="kicker">Stage 1</div>
      <h2>Self-Play League Structure</h2>
      <p className="intro">
        Training runs as a <b>league</b>: a roster of decks that all improve
        together, playing each other and their own past selves. Only the
        primary league is the training target; the pipeline can also build a
        frozen twin as a benchmark.
      </p>

      <div className="league-diagram">
        <div className="pop-box">
          <h4>Primary League</h4>
          <div className="pop-sub">e.g. <code>small_v2</code> — the actual thing being trained</div>
          <div className="sub-item"><b>Live nets</b> — one <code>live.pt</code> per deck, updated every PPO step</div>
          <div className="sub-item"><b>Archive</b> — rolling window of 32 frozen historical snapshots per deck (PFSP opponent pool)</div>
          <div className="sub-item"><b><Term k="pfsp">PFSP</Term> sampler</b> — picks which deck, then live vs a frozen snapshot (a snapshot with probability <code>checkpoint_opponent_rate</code>, 0.15); the deck and the snapshot are weighted toward opponents this deck is currently losing to</div>
        </div>
        <div className="pop-box dim">
          <h4>Training League <span className="hint">(twin, pipeline only)</span></h4>
          <div className="pop-sub">same roster/mechanics, independent trajectory, frozen size</div>
          <div className="sub-item"><b>Fixed at 10,000 games/deck</b> (<code>TRAINING_LEAGUE_GAMES</code>; 10,008 at 24-game iterations) — never extended, even as the primary keeps training</div>
          <div className="sub-item">Exists purely as a <b>benchmark opponent pool</b> — since it stops improving, a rising win rate against it isn't confounded by "everyone got better together"</div>
          <div className="sub-item">Built only by <code>run_training_pipeline.py</code>, when the config sets <code>create_training_league: true</code>. The current lean runs have none</div>
        </div>
      </div>
      <div className="pop-link">under the pipeline, both populations feed round-robin evaluation ↓ (see <a href="#validation">Validation</a>)</div>

      <h3 className="sub">One training session, step by step</h3>
      <Card>
        <ol style={{ color: '#b8c0d0', paddingLeft: 20, fontSize: 13, margin: 0 }}>
          <li>Load (or resume) every train deck's network and optimizer state from <code>live.pt</code>, plus its mulligan net with a separate optimizer.</li>
          <li>Per iteration, per train deck: sample an opponent (PFSP-weighted deck, then live-vs-snapshot), collect rollout games, run a PPO update on that deck's own buffer — and also update any <i>other</i> train deck whose buffer was generated as a live opponent in those same games ("salvaging"). With <code>overlap_collect</code>, workers collect the next deck's games while the GPU updates the current one.</li>
          <li>Every 8 iterations (or the session's last one), flush accumulated mulligan-decision transitions through one REINFORCE step per deck: every 192 games/deck at the baseline's 24 games per iteration, every 768 at v2's 96.</li>
          <li>When cumulative games cross the snapshot cadence (<code>snapshot_every_games</code>, 200; snapshots land on iteration boundaries, so every 192 games/deck under both recipes, and snapshot id <i>k</i> holds <code>(k + 1) × 192</code> games), freeze a new snapshot per deck into the league pool, save live checkpoints + optimizer state + opponent stats, and update <code>progress.json</code>.</li>
          <li>Always re-save live checkpoints at session end.</li>
        </ol>
      </Card>
      <p className="intro">
        A v2 run is <b>one</b> such session: <code>analysis/eval/run_lr_decay.py --lean 520</code> runs{' '}
        <code>run_league.py</code> for 520 iterations of 96 games (49,920 games/deck), with the learning-rate schedule
        applied and <code>overlap_collect</code> on. The pipeline runner (<code>run_training_pipeline.py</code>) instead
        chains sessions in chunks of <code>checks_cadence_pct</code> of <code>total_games</code>, running the in-run
        validation suite after each.
      </p>

      <div className="grid">
        <Card title="PFSP opponent weighting — weight vs. this deck's win rate against a candidate">
          <Curve fn={wr => 0.1 + (1 - wr) ** 0.5} xMin={0} xMax={1} yMin={0.1} yMax={1.1}
                 xTicks={[0, 0.5, 1]} yTicks={[0.1, 0.6, 1.1]} xFmt={v => `${(v * 100).toFixed(0)}%`} yFmt={v => v.toFixed(1)} />
          <p className="hint" style={{ margin: '8px 0 0' }}>
            weight = 0.1 + (1 − win_rate)^<code>pfsp_power</code>, with <code>pfsp_power</code> = 0.5 (shown). A never-played opponent starts at a
            neutral 0.5 win-rate prior. The 0.1 floor keeps even lopsided matchups in rotation instead of dropping to zero.
            Games with no winner, and games with a forced 0-land hand, don't enter the tallies.
          </p>
        </Card>
      </div>
      <Drill summary="Why pfsp_power 0.5, not 2.0">
        2.0 sharpened the weighting backwards for this league: it sent three of four decks into 58–77% of their games
        in matchups they win under 25% of. 0.5 keeps the pull toward hard opponents gentle. Also (baseline recipe):
        24 games per iteration, not one per worker — at 6 games per update, every PPO update spent its whole trust region
        on six games (<code>approx_kl</code> 0.044 against a 0.03 target). v2 collects 96.
      </Drill>
      <Drill summary="Archive & snapshot eviction">
        Each deck keeps at most 32 snapshots as PFSP opponents. When a new
        snapshot would overflow that window, the oldest one is moved (never
        deleted) into <code>&lt;deck&gt;/archive/</code>. Archived snapshots
        stay playable — every snapshot a deck ever took is kept (one per
        192 games/deck), which is what lets the history checks and the offline
        tools (<a href="#validation">below</a>) play the
        current net against its own past selves at any age, even long after
        they left the active window.
      </Drill>
    </section>
  )
}

function Model() {
  return (
    <section id="model">
      <div className="kicker">Stage 2</div>
      <h2>Model Architecture</h2>
      <p className="intro">
        Every deck owns its <b>own</b> encoder and trunk — nothing is shared
        across decks but the card-index vocabulary. That costs cross-deck transfer, but means one deck's
        representation never has to compromise for another's.
      </p>

      <div className="arch-flow">
        <ArchNode t="Card tokens, both seats" d="battlefield · graveyard · stack · exile (both) + own hand + revealed cards (deciding seat)" />
        <ArchDown />
        <ArchNode t={<><Term k="set_transformer">SetTransformer</Term> encoder</>}
                  d={<>2-layer <Term k="self_attention">self-attention</Term>, 4 heads, d_model=64, feed-forward 128 (defaults) — every token attends to every other</>} />
        <ArchDown />
        <div className="arch-branch">
          <ArchNode t={<><Term k="pma">PMA</Term> pool + sum pool → "mine" summary</>} d="attention pool (a weighted mean) ‖ plain sum, so counts survive" />
          <ArchNode t={'PMA pool + sum pool → "theirs" summary'} d="split by side flag; an empty side pools to an exact zero" />
        </div>
        <MergeConnector />
        <div className="merge-label"><b>↓</b>both summaries feed the trunk below — mine_summary directly, theirs_summary by modulating it (<Term k="film">FiLM</Term>)</div>
        <ArchNode t="Trunk — 2×128, FiLM-conditioned" d="mine_summary + scalar globals in, gated by γ·h+β from theirs_summary" />
        <ArchDown> + previous action embedding, and which token the previous pick pointed at</ArchDown>
        <ArchNode t={<><Term k="gru">GRU</Term> (recurrent memory, 128 wide)</>} d={'carries history the board alone doesn\'t show, e.g. "opponent held up mana and passed"'} />
        <ArchDown />
        <div className="arch-heads">
          <ArchNode t="Critic head" d="scalar value estimate" />
          <ArchNode t="Fixed-action head" d="logits over the menu-shaped action table" />
          <ArchNode t="Pointer head" d="scores legal targets against token representations" />
        </div>
      </div>
      <p className="hint" style={{ textAlign: 'center' }}>
        the fixed-action logits and pointer scores are concatenated into one softmax — see <a href="#actions">Action Space</a>
      </p>

      <Drill summary="Per-token features (what each card contributes)">
        <b>Static half</b> — doesn't change turn to turn: mana cost pips (normalised by the largest printed cost), card
        type one-hot, base power/toughness, keyword multi-hot, mana-production features, spec-key multi-hot,
        pending-kind multi-hot, extra-flag multi-hot (artifact / basic / defender / indestructible / devoid / changeling /
        enchantment), subtype multi-hot (a Changeling shows every creature type) — plus a <b>card-behavior block derived
        from the card's own code</b> (<code>card_behavior.py</code>): the engine primitives a card's <code>resolve</code>{' '}
        reaches and how big its numbers are. Without it Cast Down and Unexpected Fangs, Lightning Bolt and Galvanic Blast,
        or Dispel and Mental Note collapsed to the same vector.
        <br /><br />
        <b>Dynamic half</b> — current state: <code>cost_reduction_delta</code> (own hand only: how much cheaper the card
        is right now), untapped / tapped, effective P/T (signed), blocked / blocking / attacking / summoning-sick flags,
        aura count and attached flag, targeted-by-mine / targeted-by-theirs, three bits for a "revealed" holding-zone
        card (<code>decision_focus</code> / <code>revealed_kept</code> / <code>revealed_disposed</code>: the card now
        being placed, and where earlier ones went), counter counts, zone one-hot, side flag, and two copy counts (how
        many identical cards, and how many identical-state cards, are present — attention is a weighted mean, so without
        these six Mountains would look like one), and link slots pairing an aura with its host, a spell with its target
        and a blocker with its attacker (numbered canonically, so token order never matters), plus which player a spell
        targets. Every feature is scaled into [0, 1]; only effective power is signed, in [−1, 1].
        <br /><br />
        <b>Hidden information.</b> The opponent's hand and both libraries are never tokenized — their sizes are scalars.
        The exceptions are the cards a player may see: the "revealed" zone (a scry's or surveil's cards, Ponder's, a
        tucked card, the top card Delver of Secrets may reveal), for the deciding seat only; the opponent's hand during
        Mesmeric Fiend's pick; and impulse-exiled cards, tokenized as face-up exile (406.3). <b>D-72</b>, an unauthorized
        deviation: Lead the Stampede's five looked-at cards are not tokenized (the comment is in{' '}
        <code>features.py::build_token_set</code>).
      </Drill>
      <Drill summary="Scalar globals (non-tokenized state)">
        Turn number, whose turn it is, lands played this turn, mulligans taken (both seats), mana pools by colour (both
        seats), phase one-hot, life totals twice — capped at 200, and again at fine resolution capped at 20 so life 0 to
        20 spans all of [0, 1] (P1, standard in every deck network) — library sizes, opponent hand size, whether the
        stack targets either player, on-the-play, the opponent's cleanup discards, who holds the initiative and which
        Undercity room each player's dungeon marker is in, and exact per-side counts (permanents by card type, untapped
        by type, graveyard, exile, stack entries; plus the agent's own hand size). Concatenated with the "mine" summary
        before the trunk.
      </Drill>
      <Drill summary="Configurable capacity (encoder shape, trunk width)">
        The encoder's <code>d_model</code>, <code>n_layers</code> and <code>dim_feedforward</code> and the trunk's
        <code> trunk_hidden</code> are config keys for freshly built decks (both entry points read them); every loader
        reads the shape back off the checkpoint, so a run can't be resumed into a different architecture by accident.
        The head count follows from <code>d_model</code> (16 dimensions per head), and the pooled summary is{' '}
        <code>2 × d_model</code> wide (attention pool ‖ sum pool). Defaults are the 64-wide / 2-layer / feed-forward
        128 encoder and 2×128 trunk described above. A pipeline run's <code>manifest.json</code> records the resolved
        architecture; a lean run writes none.
      </Drill>
      <Drill summary="Why FiLM instead of just concatenating the opponent summary">
        A small conditioner MLP turns <code>theirs_summary</code> into
        per-layer <code>(γ, β)</code> pairs that rescale and shift each trunk
        layer's activations (<code>γ·h + β</code>), rather than appending it
        as extra input features. The opponent's board state gates how the
        trunk processes your own state, instead of just being one more thing
        concatenated in.
      </Drill>
      <Drill summary="Why a GRU on top of an already-Markov board state — and its limit">
        The encoded board shows the present, but recent history still carries information it doesn't — what mana got
        held up and passed, what was declined last turn, which card went back from a hand. The GRU is fed the trunk
        output plus an embedding of the agent's own previous action (and which token that pick pointed at). PPO updates
        replay whole episodes through it in order from a zero hidden state — see <a href="#ppo">PPO Training</a>.
        <br /><br />
        <b>The limit.</b> Its memory is 128 numbers (the trunk width), and it steps only at the agent's own real
        decisions (a forced move skips the network), so not at all on more than half of the opponent's turns. A public
        record of the whole game is the planned fix (see <a href="#experiments">Experiments</a>).
      </Drill>
    </section>
  )
}

function Actions() {
  return (
    <section id="actions">
      <div className="kicker">Stage 3</div>
      <h2>Action Space</h2>
      <p className="intro">
        Actions come from <b>one combined <Term k="softmax">softmax</Term></b>, not two separate
        distributions — a fixed-table entry and a pointer-scored target can
        both be legal at the same decision, so they compete in a single
        masked distribution rather than being chosen in two stages.
      </p>

      <div className="compare">
        <div className="col">
          <h4>Fixed table — menu-shaped</h4>
          <ul>
            <li>Play land / Tap and Filter mana abilities / Cast a spell / Activate an ability / Play from exile</li>
            <li>Forestcycle / Cycle</li>
            <li>Pass</li>
            <li>"Choose: X" by-name resolution picks (search, discard, scry/surveil ordering, …)</li>
            <li>Spend &lt;color&gt; from pool</li>
            <li>Decision buttons: Keep / Dispose, the Decline rows, Find nothing (search), Pay / Don't pay, Tuck, Reveal top card, Target: / Target any: / Choose no target (the player half of a target), Enter room, Choose color / type</li>
            <li>Mode n / X=n / Delve n / Produce &lt;color&gt; sub-decision buttons</li>
            <li>"Done blocking"</li>
          </ul>
          <p className="hint">fixed shape per deck, built once from its decklist (row order is load-bearing: checkpoints index into it). No mulligan rows — the mulligan net owns every pregame decision — and no undo.</p>
        </div>
        <div className="col">
          <h4>Pointer head — context-shaped</h4>
          <ul>
            <li>Attack, assign blocker</li>
            <li>Choose target: one of my permanents (Aura hosts, sacrifice costs, …) / an opponent's permanent</li>
            <li>Assign combat damage to a blocker</li>
            <li>Any-target effects, creature half</li>
            <li>Identity-matched picks: choose cast copy, choose graveyard card (or a card from a revealed hand), choose stack target</li>
            <li>Mana sub-decisions: which permanent of a named source to tap; a mana ability's target</li>
          </ul>
          <p className="hint">variable length — one score per currently legal token, masked by what's actually pending (at most one category at a time)</p>
        </div>
      </div>
      <MergeConnector viewBox="0 0 700 26" left={175} right={525} mid={350} wide />
      <div className="merge-label"><b>↓</b>both halves concatenate into one decision below</div>
      <div className="merge-box">
        <Card title="Single masked softmax over both halves" style={{ display: 'inline-block', textAlign: 'left', maxWidth: 460 }}>
          <p className="hint" style={{ margin: '6px 0 0' }}>
            Pointer targets are matched by object identity for graveyard / stack / revealed-hand picks, combat damage
            and mana sources, or by <code>(name, slot)</code> on the right player's battlefield for the other
            permanent picks — so two identically-named permanents or spells are still targeted correctly.
          </p>
        </Card>
      </div>
    </section>
  )
}

function Reward() {
  return (
    <section id="reward">
      <div className="kicker">Stage 4</div>
      <h2>Reward Function</h2>
      <p className="intro">
        The reward is almost entirely win/loss. The only shaping on top is a
        small, capped, saturating penalty for wasting mana — applied only to
        the seat that ends up winning, so a losing trajectory is never worse
        off for having burned mana along the way.
      </p>

      <div className="grid-2">
        <Card title="deploy_reward_v6 — the production reward">
          <pre className="code">{`with_dense_mana_burn_penalty(
    flat_win_loss_reward(),
    mana_burn_c=2.9,
    mana_burn_p=4.0,
    game_penalty_cap=1.5,
    refund_on_loss=True,
    mana_burn_weight=0.5,
)`}</pre>
        </Card>
        <Card title="Terminal band">
          <p className="hint" style={{ margin: 0 }}>
            +1.0 win · −1.0 loss, no-winner timeout or draw · 0.0 every non-terminal step. No efficiency or sloppiness term
            at this level — every win scores the same, every loss scores the same.
          </p>
        </Card>
        <Card title="Single-pip mana-burn charge per turn, by pips burnt" style={{ gridColumn: '1 / -1' }}>
          <Curve fn={x => 0.5 * hill(x, 2.9, 4.0)} w={860} h={150} xMin={0} xMax={8} yMin={0} yMax={0.5}
                 xTicks={[0, 1, 2, 3, 4, 5, 6, 7, 8]} yTicks={[0, 0.25, 0.5]} yFmt={v => v.toFixed(2)} />
          <p className="hint" style={{ margin: '8px 0 0' }}>
            0.5 · <Term k="hill">hill</Term>(x, c=2.9, p=4.0) — reset every turn, only charged if this seat wins the game, capped at 1.5 total across the whole game.
          </p>
        </Card>
      </div>

      <p className="intro">
        Worst-case win reward is <code>1.0 − 1.5 = −0.5</code>; every loss is exactly <code>−1.0</code>.
        A win always outscores any loss by at least 0.5 — the shaping term can
        never flip a win into looking worse than a loss.
      </p>

      <Drill summary={'What counts as "burn" (single-pip tagging)'}>
        Only mana-producing events that add exactly <b>one</b> floating
        symbol are tagged — a plain land or a one-mana dork like Llanowar
        Elves. Board-scaled abilities (Priest of Titania's count-all tap, a
        fully-online Tron land) are never blamed, because spending always
        consumes an untagged pip first. So the penalty targets genuinely
        avoidable waste, not correct big taps that happen to leave some
        unused.
      </Drill>
      <Drill summary={'Why "winner-only" and why deferred, not a terminal refund'}>
        Charging the loser too would make passive, mana-inefficient-but-safe
        play look better than a real attempt to win — so the penalty is
        deferred per-turn and only actually applied at game end if this seat
        won. That's <i>not</i> the same as computing the whole game's burn and
        refunding it as one lump sum at the end: under <Term k="gae">GAE</Term>, a charge written
        at step t lands directly in that step's advantage estimate, while a
        terminal-only refund would reach step t discounted by
        <code>(γ·λ)^k</code> — leaving early-game burns mostly un-refunded. Per-turn
        deferral keeps a losing trajectory bit-for-bit identical to one that
        never burned any mana.
      </Drill>
    </section>
  )
}

const PPO_ROWS = [
  [<>Learning rate (<Term k="adam">Adam</Term>, per-deck)</>, '2e-4 (flat)', '2e-4 → 2e-5, linear over the run (applied by run_lr_decay.py, not a config key)'],
  ['Mulligan-net learning rate (separate Adam)', '1e-3', '1e-3 (not decayed)'],
  [<Term k="gamma">γ (discount)</Term>, '0.99', '1.0'],
  [<Term k="gae_lambda">GAE λ</Term>, '0.95', '0.97'],
  [<Term k="clip_range">Clip range</Term>, '0.2', '0.2'],
  [<Term k="vf_coef">Value-function coefficient</Term>, '0.5', '0.5'],
  [<Term k="max_grad_norm">Max grad norm</Term>, '0.5', '0.5'],
  [<Term k="target_kl">Target KL (epoch-level early stop)</Term>, '0.03', '0.03'],
  [<Term k="epochs_per_update">Epochs per update</Term>, '4', '4'],
  ['Advantage-normalization floor (adv_norm_floor)', '0', '0'],
  [<Term k="minibatch">Minibatch size</Term>, '4 → 16 episodes (stepped)', '4 → 16 episodes (stepped)'],
  [<Term k="entropy_coef">Entropy coefficient</Term>, '0.02 → 0.005 (linear anneal)', '0.02 → 0.005 (linear anneal)'],
  ['Games per deck per iteration', '24', '96'],
  [<>Token-row budget per pass (<code>max_token_rows</code>)</>, 'none (one pass per minibatch)', '40,000 (the chunked update)'],
  ['Game horizon', '120 turns', '120 turns'],
]

function Ppo() {
  return (
    <section id="ppo">
      <div className="kicker">Stage 5</div>
      <h2>PPO Training</h2>
      <p className="intro">
        Standard clipped-surrogate PPO, with two schedules that ramp over the
        first 50,000 cumulative games per deck: minibatch size grows in steps
        as training stabilizes, and the entropy bonus anneals down as
        exploration matters less. The code defaults (<code>PPO_DEFAULTS</code>,{' '}
        <code>baseline_settings.json</code>) are the baseline recipe. The <b>v2 recipe</b>{' '}
        (<code>small_v2.json</code>, the default for new runs since 2026-11-20) changes three things — a linear
        learning-rate decay, γ 1 with λ 0.97, and 96 games per iteration — and adds the chunked update. A v2 run is
        49,920 games/deck, so both 50k schedules span the whole run.
      </p>

      <Card>
        <DataTable head={['Hyperparameter', 'Baseline (code defaults)', 'v2 (default since 2026-11-20)']} rows={PPO_ROWS} />
      </Card>
      <p className="hint">
        The decayed rate is set before each PPO update from <code>progress.json</code>'s game count, which advances at
        every snapshot, so it steps once per 192 games. A config's <code>ppo</code> object overrides these per league;
        an unknown key is a hard error.
      </p>

      <div className="grid">
        <Card title="Entropy coefficient — linear anneal">
          <Curve fn={g => 0.02 + (0.005 - 0.02) * Math.min(1, g / 50000)} xMin={0} xMax={60000} yMin={0} yMax={0.02}
                 xTicks={[0, 25000, 50000]} yTicks={[0, 0.01, 0.02]} xFmt={kFmt} yFmt={v => v.toFixed(3)} />
          <p className="hint" style={{ margin: '8px 0 0' }}>start 0.02, floor 0.005, held flat after 50,000 cumulative games/deck (a v2 run ends at 49,920, just short of the floor)</p>
        </Card>
        <Card title="Minibatch size — stepped ramp (in episodes)">
          <Curve fn={g => Math.min(4 * 2 ** Math.floor(Math.min(1, g / 50000) * 6), 16)} xMin={0} xMax={60000} yMin={0} yMax={16}
                 xTicks={[0, 25000, 50000]} yTicks={[4, 8, 16]} step xFmt={kFmt} />
          <p className="hint" style={{ margin: '8px 0 0' }}>doubles at sixths of the 50,000-game horizon, capped at 16 (reached at ~16.7k games)</p>
        </Card>
      </div>

      <Drill summary="Why minibatches are counted in episodes, and how a pass is packed">
        The recurrent trunk needs each episode replayed through the GRU in
        temporal order from a zero hidden state — so PPO's update never
        shuffles individual transitions, only which whole episodes land
        together in a minibatch. The whole buffer's token batch is padded once per update and sliced per minibatch. Each
        forward/backward pass pads its episodes in time to the longest among them; padded steps carry no weight, and
        their log-ratio is pinned to 0 before the exponential so they can't make the loss non-finite. With{' '}
        <code>max_token_rows</code> (v2: 40,000), a minibatch's episodes are split, longest first, into chunks of at most
        that many token-rows (episodes × longest episode × widest board); the chunks' gradients accumulate and the
        optimizer steps once per minibatch — the same update up to floating-point rounding, with GPU memory bounded. An
        episode is never split. The update refuses to run if a stored action violates the legal-action mask it was
        stored with.
      </Drill>
      <Drill id="metrics" summary="What each logged metric means">
        These are the numbers charted per deck, per PPO update, on the{' '}
        <Link to="/stats">Validation Stats</Link> page (<code>kind: "ppo"</code> lines of <code>metrics.jsonl</code>):
        <ul>
          <li><b>entropy</b> — masked mean entropy of the action distribution over real (non-padded) steps</li>
          <li><b>approx_kl</b> — Schulman's k3 estimator, non-negative: how far the policy had moved from the one that collected the data, going into the minibatch's step. A diagnostic; the early stop uses the epoch's mean</li>
          <li><b>clip_fraction</b> — share of steps where the probability ratio moved outside the clip range</li>
          <li><b>explained_variance</b> — how well the value head predicts returns, measured before the update</li>
          <li><b>adv_std</b> — raw (pre-normalization) advantage standard deviation</li>
          <li><b>epochs_run</b> — epochs before <code>target_kl</code> stopped the update (4 = no early stop)</li>
          <li><b>max_abs_log_ratio</b> — the largest |log π_new − log π_old| over every real step of every minibatch: a collapse on one step shows here when no mean moves (a healthy update is well under 1)</li>
        </ul>
        <code>policy_loss</code>, <code>value_loss</code>, <code>entropy</code>, <code>approx_kl</code> and{' '}
        <code>clip_fraction</code> are the last minibatch's; their <code>*_mean</code> variants average every minibatch
        of every epoch run, weighted by real steps.
      </Drill>
    </section>
  )
}

function Mulligan() {
  return (
    <section id="mulligan">
      <div className="kicker">Stage 6</div>
      <h2>Mulligan Net</h2>
      <p className="intro">
        A separate, small network makes the keep/mulligan and bottoming
        decisions — trained with <Term k="reinforce">REINFORCE</Term>, not PPO, because a mulligan is one
        pregame decision scored by the whole game's eventual outcome: a <Term k="bandit">bandit
        problem</Term>, not a sequential-credit-assignment one.
      </p>

      <div className="arch-flow" style={{ marginTop: 14 }}>
        <ArchNode t="Opening hand, tokenized" d="same token pipeline as the main net" />
        <ArchDown />
        <ArchNode t="Shared encoder — frozen (no_grad)" d="reused from this deck's DeckNetwork, PPO trains it — the mulligan optimizer never touches it" />
        <ArchDown />
        <ArchNode t="Mulligan trunk — 64 → 64, Tanh" d="mine_summary + mulligans-taken + on-the-play" />
        <ArchDown />
        <div className="arch-heads">
          <ArchNode t="Keep / mulligan head" />
          <ArchNode t="Bottom-card pointer" />
          <ArchNode t={<Term k="baseline">Value baseline</Term>} />
        </div>
      </div>

      <p className="intro">
        Reward is symmetric and game-level: +1.0 if this seat wins, −1.0 otherwise — no separate penalty for mulliganing
        more. Loss = policy loss + 0.5·value loss − 1.0·entropy, one step per flush (every 8 iterations: 768 games/deck
        under v2).
      </p>

      <Drill id="probe-hands" summary="Probe hands — why evaluation needs synthetic hands">
        Self-play rarely draws extreme opening hands naturally (0-land or
        7-land hands are just unlikely with a normal deck), so there isn't
        enough natural data to see how the net behaves at those land counts.
        The <code>mulligan_audit</code> validation check (a pipeline check; the current lean runs don't run it) builds
        synthetic, seeded 7-card hands at every achievable land count (skipping counts a
        deck's list literally can't produce), runs them through the current
        live weights, and reports P(mulligan), its spread across variants, and
        decision entropy in bits at each land count — comparable across
        training checkpoints since the sampling is seeded.
      </Drill>

      <Callout title="Settled">
        The entropy coefficient of 1.0 was set on 2026-08-24, and every league run since uses it: at 0.01 the head
        collapsed toward "always keep", at 3.0 P(mulligan) went flat at ~50/50. Against a fixed mulligan rule, the learned
        mulligan showed no difference at convergence (50.5% [47.7, 53.3]). A fixed rule in early training only, to cut
        outcome noise, is to be tested later (owner, 2026-12-24).
      </Callout>
    </section>
  )
}

const CHECKS = [
  [<b>primary_vs_primary_round_robin</b>,
    <>Every primary-league deck vs. every other, mirrors included, <Term k="greedy_argmax">greedy (argmax)</Term> play. Mirror games are excluded from each deck's win totals (they used to count as guaranteed wins).</>,
    'current live weights, within the same league'],
  [<b>primary_vs_training_round_robin</b>,
    'Full cross product, primary roster × training-league twin; also sums per-deck mana-burn totals',
    <>the frozen training-league twin (see <a href="#league">Self-Play League</a>)</>],
  [<b>mulligan_audit</b>,
    "Buckets the round robins' own opening-hand decisions by land count, plus a fresh seeded probe-hand pass",
    'n/a — post-hoc + synthetic hands'],
  [<b>strength_history</b>,
    <>Current agents vs. their own snapshots <em>and</em> every deck's snapshots, at a ladder of ages (1k … 500k games/deck) — the steady-improvement curve</>,
    'frozen past selves; the opponent cannot change underneath it'],
  [<b>policy_movement</b>,
    'How far the current policy has moved from its past policies, on a fixed suite of mid-game decisions (Jensen–Shannon divergence, top-1 agreement, entropy)',
    'n/a — a fixed probe suite, no games'],
  [<b>progress_indicator</b>,
    <>The one-line answer to "is the league still learning?" — <b>IMPROVING / CHURNING / STUCK / FLAT / WARMUP</b>, built from the two checks above. Report only.</>,
    'n/a — summarises strength_history + policy_movement'],
  [<b>round_robin_review</b>,
    <>Human-review only, 2 games/pairing, writes full replay logs into the webapp's <Link to="/replay">Game Replay</Link> viewer</>,
    'current live weights'],
]

const OFFLINE = [
  [<code>analysis/eval/compare_arms.py</code>,
    'Head-to-head at matched age: arm A\'s snapshot vs arm B\'s snapshot of the same id, per deck and pooled over the decks and the given (adjacent) ids, greedy, paired seeds. Per-deck rows show whether the sign agrees. With one league on both sides and different ids, the continue-vs-stop test.'],
  [<code>analysis/eval/quality_probe.py</code>,
    'Absolute quality, in mirror games: does the critic respond to life totals, does the policy take free lethal and chump when it must, is the value calibrated. The full suite pairs counterfactual modes against the plain policy: forced lethal / chump / all-out attack, sampled play, and nomem / nohidden / noprev (memory and previous-action inputs removed).'],
  [<><code>analysis/eval/unit_health.py</code> + <code>report_metrics.py</code></>,
    'The 5k-game health gate (see Experiments): inactive, constant and saturated units and effective rank per layer; KL, explained variance and NaN rows from metrics.jsonl.'],
  [<code>python -m evaluation probe run</code>,
    'Policy movement of a finished run at a ladder of ages (1k games/deck … final), on the fixed probe suite, with its two scale references.'],
  [<code>python -m evaluation history matrix / field</code>,
    'The strength_history sweeps, retrospectively: each age vs every older age, and final agents vs every deck\'s history.'],
  [<code>analysis/eval/run_snapshot_round_robin.py</code>,
    'Transitivity: K snapshots of a deck played pairwise; 3-cycles, a Bradley–Terry (Elo) fit and its residual against pure sampling noise, and whether rating rises with age.'],
  [<><code>run_best_response.py</code> / <code>check_best_response.py --exploit</code></>,
    'P4 exploitability: a learner starts from a deck\'s final agent and trains against the frozen final agents only; its score minus the frozen agent\'s own (50% in the mirror) is the deck\'s exploitability.'],
]

function Validation() {
  return (
    <section id="validation">
      <div className="kicker">Stage 7</div>
      <h2>Validation & Evaluation</h2>
      <p className="intro">
        Two paths. The pipeline runner checks a league while it trains; the current runs train lean, with no in-run
        checks, and are measured afterwards from their kept snapshots. Both play through the same{' '}
        <code>evaluation/</code> machinery.
      </p>

      <h3 className="sub">In-run checks (run_training_pipeline.py)</h3>
      <p className="intro">
        Seven checks (<code>validation/</code>) run after each training chunk: every <code>checks_cadence_pct</code> of
        a league's <code>total_games</code> (code default 5%; <code>baseline_settings.json</code> sets 10,{' '}
        <code>small_v2.json</code> 5), <code>checks_games</code> = 50 games per pairing, and 100 / 40 games per
        history cell (<code>history_checks_games</code> / <code>field_checks_games</code>). A check that raises is logged
        and skipped — a bad validation run never aborts training.
      </p>

      <Card><DataTable head={['Check', 'What it measures', 'Opponent']} rows={CHECKS} /></Card>

      <h3 className="sub" id="history-checks">History checks — is the league still learning?</h3>
      <p className="intro">
        The three history checks exist because a league's own win rates cannot answer that:
        everyone improves together, so the primary-vs-primary rate sits near 50% whatever
        happens. They measure against <em>frozen</em> agents instead, read off the archived
        snapshots (one per 192 games/deck, so a finished run can be
        evaluated at any earlier age — offline too, with <code>python -m evaluation history</code> and <code>probe run</code>).
      </p>
      <Card>
        <DataTable head={['Measurement', 'How to read it']} rows={[
          [<><b>Current vs own past selves</b><br /><span className="hint">strength_history · own</span></>,
            'Score against the deck\'s own snapshot at each ladder age. Steady improvement means older selves are beaten more and more clearly; a plateau is the same row reading the same at later ticks. Against recent selves it sinks toward 50%; against very old ones it saturates near 100% and says little.'],
          [<><b>Current vs every deck's history</b><br /><span className="hint">strength_history · field</span></>,
            "All decks' current agents (pooled) against deck B at each age. It falls as B improves and flattens where B stopped improving — a fixed yardstick on each deck's learning, and a check that progress generalises beyond a deck's own history."],
          [<><b>Policy movement</b><br /><span className="hint">policy_movement</span></>,
            <>A fixed suite of mid-game decisions (turn ≥ 5, ≥ 6 permanents, ≥ 3 legal actions), recorded once from fixed-seed games of the throwaway <code>small_probe_seed</code> league; each checkpoint is replayed over the same games (recorded actions fed back in, so its GRU sees the same history) and its action distribution compared with the current policy's.
              The suite is tied to the action table it was recorded on (<code>load_probe</code> refuses any other), so an engine change to a deck's table means recording it again.
              Two scale references are printed: snapshots one interval apart (a normal step) and a random net (unrelated policies).
              <b> Movement is not progress</b> — a flat strength curve with a moving policy is churning; with a frozen one, stuck.</>],
        ]} />
      </Card>
      <p className="intro" id="indicator">
        <b>The indicator's rule.</b> For each deck the reference is its own snapshot at the largest ladder age that is no newer than 0.6× its current age
        and at least 10k games old (the reference cell plays 4× the usual games). The pooled score of the current agents against their reference selves gets a 95% interval:
        <b> IMPROVING</b> if the interval is above 50%; otherwise <b>CHURNING</b> if the policy has moved ≥ 25% of the way to an unrelated policy, <b>STUCK</b> if it has not,
        <b> FLAT</b> if there is no probe, and <b>WARMUP</b> before any reference exists. The thresholds are <em>provisional</em>: replayed over the 4-deck history of the
        11-deck main-league run, the label flickered between IMPROVING and CHURNING once the true gain per interval fell below what a few hundred games can resolve, so read the printed numbers, not just the label.
        It never stops or changes training. The same verdict rule (<code>evaluation/verdicts.py</code>) is used by the in-run check and by the offline report, which re-derives the label at every tick.
      </p>
      <Callout title="Retired: vs_history">
        An earlier check pitted each deck against only two past selves (its oldest active and oldest archived snapshot). The first saturates by ~7k games
        and the second moves with the window, so the ladder above replaced it; old <code>vs_history</code> lines remain readable in archived runs.
      </Callout>

      <h3 className="sub">Offline evaluation (what the current runs use)</h3>
      <p className="intro">
        Run after training, from the kept snapshots, so evaluation never shares the machine's six cores with a training
        run. After each baseline run: quality probes at snapshot ids 26, 52, 104, 208 and 259 (~5k to 49,920 games/deck)
        and on the live net, and policy movement at a ladder of ages up to the final net. Experiment arms are read with matched-age
        head-to-heads (see <a href="#experiments">Experiments</a>).
      </p>
      <Card><DataTable head={['Tool', 'What it measures']} rows={OFFLINE} /></Card>

      <Drill summary="Correctness tests behind the numbers">
        The pipeline sits on layered tests (unit / component / integration): encoder contract, independent-oracle and metamorphic
        checks, a golden pin of the encoded observation, action-space and training suites, and engine state-integrity /
        determinism suites. Two planted-bug sweeps check that the tests catch real defects: 50 injected encoder bugs and
        64 in the agent pipeline. Under them is the engine's per-card oracle-conformance suite (see{' '}
        <a href="#game">The Game</a>). Changing the encoder changes its input width, so existing checkpoints become invalid by design.
      </Drill>

      <p className="intro">
        <b>Win rate</b> in the validation round robins is <code>wins / games</code> per deck or pairing side, from the
        engine's own <code>game_over</code> event; a no-winner game (timeout or draw) counts in <code>games</code> as a
        game without a win. <b>Scores</b> from <code>evaluation/</code> (the history checks, the head-to-heads and every
        offline tool above) are <code>(wins + 0.5 · ties) / games</code>, a no-winner game counting half, with a Wilson
        95% interval.
      </p>

      <Callout title="Where this data goes">
        A lean run (the current baselines) mirrors only its <code>metrics.jsonl</code>, <code>progress.json</code> and
        each deck's PFSP tallies into this webapp's working copy, and publishes nothing. Under the pipeline every check's
        output and the run's <code>manifest.json</code> (resolved config, network architecture, git commit, sessions) are
        mirrored too, and each tick commits and pushes them — which is what powers the{' '}
        <Link to="/stats">Validation Stats</Link> page. The metric names there (entropy, approx_kl, win_rate, keep_rate,
        score, js, …) are exactly the ones described on this page.
      </Callout>
    </section>
  )
}

const CONFIG_ROWS = [
  ['league_name', 'checkpoint directory name'],
  ['extends', 'inherit from another config (e.g. baseline_settings.json); a child\'s keys replace its parent\'s one level deep, so a child\'s ppo object replaces the parent\'s whole ppo object'],
  ['roster', 'which decks this league trains and plays'],
  ['total_games', 'target cumulative games per deck (small_v2: 49,920)'],
  ['create_training_league', <>pipeline only: build the frozen benchmark twin (see <a href="#league">Self-Play League</a>)</>],
  ['checkpoint_opponent_rate', 'probability a sampled opponent is a frozen snapshot rather than the live net (0.15)'],
  ['pfsp / pfsp_power', 'PFSP on/off, and the sharpness exponent on the weighting curve (0.5)'],
  ['games_per_iteration', 'games collected per deck before each PPO update (baseline 24, v2 96)'],
  ['n_workers', 'rollout worker processes (6) — speed only, does not change what is learned'],
  ['snapshot_every_games', 'cumulative-game cadence for freezing a new league snapshot (200, so every 192 games at both iteration sizes)'],
  ['checks_cadence_pct / checks_games', 'pipeline only: how often the validation suite runs (code default 5% of total_games; baseline_settings.json 10, small_v2.json 5) and games per pairing (50)'],
  ['history_checks_games / field_checks_games', 'pipeline only: games per own-history cell (100) and per other-deck-history cell (40)'],
  ['stratify_0land_pct', 'pipeline only: chance of forcing a 0-land opening hand when the opponent is a frozen snapshot'],
  ['overlap_collect', 'workers collect the next deck\'s games while the GPU updates the current one (one update stale for decks seen as opponents). Measured 24% faster with no detectable cost to learning; on in small_league.json, and forced on by the lean launcher'],
  ['probe_states_dir / history_ladder / history_checks', 'the fixed probe suite for policy_movement, the ladder of anchor ages for strength_history, and an off switch for all three history checks'],
  ['encoder / trunk_hidden', 'network capacity for freshly built decks (d_model, n_layers, dim_feedforward; trunk widths) — see Model Architecture'],
  ['ppo', <>partial override of <code>PPO_DEFAULTS</code> (incl. <code>max_token_rows</code>) — unknown keys are a hard error. The learning-rate decay is not a key: <code>run_lr_decay.py</code> applies it</>],
]

const TREE = `checkpoints/
├── <b>vocab.json</b>                <span class="c"># shared card-name → index, append-only across every league</span>
└── &lt;league&gt;/
    ├── <b>session.txt</b>           <span class="c"># last session number</span>
    ├── <b>progress.json</b>         <span class="c"># cumulative_games_per_deck, last_batch_size</span>
    ├── <b>manifest.json</b>         <span class="c"># pipeline runs only: config, network architecture, git commit, sessions (+ history of changes)</span>
    ├── <b>metrics.jsonl</b>         <span class="c"># one line per session start / PPO update / mulligan flush / validation result</span>
    ├── &lt;deck&gt;/
    │   ├── <b>live.pt</b>           <span class="c"># current net + optimizer state</span>
    │   ├── <b>mulligan.pt</b>       <span class="c"># current mulligan net + its own optimizer</span>
    │   ├── <b>snapshot_&lt;id&gt;.pt</b>  <span class="c"># the newest 32 frozen historical selves (the PFSP window)</span>
    │   ├── <b>opponent_stats.json</b> <span class="c"># PFSP win/loss tallies per opponent key</span>
    │   └── archive/
    │       └── <b>snapshot_&lt;id&gt;.pt</b> <span class="c"># every older snapshot, moved not deleted: the full history</span>
    └── checks/
        └── <b>&lt;check&gt;_&lt;N&gt;games.json</b> <span class="c"># pipeline runs only: full validation output for one cadence point</span>

logs/
└── <b>lr_&lt;league&gt;.jsonl</b>          <span class="c"># run_lr_decay.py: every learning-rate change, with its game count</span>`

function Config() {
  return (
    <section id="config">
      <div className="kicker">Stage 8</div>
      <h2>Config & Checkpoints</h2>
      <p className="intro">
        A league is defined by one JSON config (optionally extending a shared
        base) and persists everything needed to resume — including surviving a
        crash mid-write — under <code>checkpoints/&lt;league&gt;/</code>.
      </p>

      <Card><DataTable head={['Field', 'Meaning']} rows={CONFIG_ROWS.map(([f, m]) => [<b>{f}</b>, m])} /></Card>

      <Card title="The configs (training_configs/)">
        <DataTable head={['File', 'Role']} rows={[
          [<b>baseline_settings.json</b>, 'run mechanics only (no league identity): the baseline recipe\'s 24 games per iteration, PFSP, snapshot cadence, workers'],
          [<b>small_league.json</b>, 'the 4-deck league, extending baseline_settings.json: the baseline recipe on four decks'],
          [<b>small_v2.json</b>, 'the v2 recipe, extending small_league.json — the default for new runs; the league small_v2, 49,920 games/deck'],
          [<b>small_v2_b.json</b>, 'its replicate: everything but the league name, trained after small_v2 (two runs per arm)'],
          [<b>small_probe_seed.json</b>, 'throwaway: ~5k games/deck of the baseline recipe, only to record the policy-movement probe suite'],
        ]} />
      </Card>

      <h3 className="sub">Checkpoint layout</h3>
      <Card><pre className="tree" dangerouslySetInnerHTML={{ __html: TREE }} /></Card>
      {/* ponytail: the tree is a static, hand-authored literal (no user input), so raw HTML is the shortest faithful port */}

      <p className="hint">
        Writes go through a temp file + atomic replace, with retry/backoff specifically to survive OneDrive's transient
        file-locking on Windows. A snapshot id <i>k</i> holds <code>(k + 1) × 192</code> games/deck.
      </p>
    </section>
  )
}

const HEALTH_GATE = [
  ['Mean KL per update', 'at most 0.010'],
  ['Near-inactive feed-forward units, last encoder layer', 'at most 10%'],
  ['Saturated trunk units', 'at most 10%'],
  ['Critic explained variance', 'at least 0.69'],
  ['NaN metric rows', 'none'],
]

const SETTLED = [
  ['The v2 recipe: lr decay, γ 1 with λ 0.97, 96 games per iteration', '54.9% against the baseline recipe at 20k and 56.7% at 50k; still gaining to 100k (57.5% against the 50k v2 runs). The default. Which of the three changes carries the gain is unknown.'],
  ['Learning-rate decay', 'From scratch, 55.9% against a control at 25k and 57.8% at 50k (one seed each). As a branch from 100k, a lead (53.2%) a second branch did not confirm (50.4%). Kept, inside v2.'],
  ['Overlapped collection (overlap_collect)', 'Not harmful (+0.10 points [−1.05, +1.25]) and 24% faster. Adopted.'],
  ['Chunked PPO update', 'Memory bounded at a 1.6 GB peak, no loss of strength (53.3% and 53.8% at 20k). Adopted.'],
  ['P1, fine-resolution life columns', 'The critic learned life, at 8.5 to 19 times the control\'s response, but the policy did not, and strength did not move (S = 50.1% [49.3, 50.9]). Kept as standard.'],
  ['P2 / P3: auxiliary life-swing heads, a life-difference prior in the critic', 'Skipped: both work on the critic, which P1 already made respond to damage, and the critic isn\'t what keeps play naive.'],
  ['One-turn tactical overrides (take free lethal, chump a lethal attack, attack with everything)', 'No change in score: one-turn tactics are not where the agents lose.'],
  ['Learned mulligan against a fixed rule', 'No difference at convergence (50.5% [47.7, 53.3]).'],
  ['Best response for elves against the frozen field', 'Ties the league agent against the field (47.6% against 47.8%); its +4 points head-to-head are mirror specialization.'],
  ['A network five times wider, on the baseline settings', 'Unstable from the start, lost at every age (27.9% at 50k). Lower learning rates fixed the update size, not the inactive units or the critic. Capacity itself was never tested; closed by the owner: wider networks showed no gain.'],
  ['Averaging the last 8 or 24 snapshots\' weights', 'No gain (48.9% and 50.2%).'],
  ['Resetting inactive units', 'No gain (48.1% against the control).'],
  ['A critic that sees hidden information', 'No detectable gain in the step-0 test.'],
  ['One deck-conditioned network shared by all decks', 'Transfer of 59.4% at 5k games, fading to 51.8% by 10k.'],
  ['More screens of PPO settings (entropy, clipping, epochs)', 'Not pursued: the optimization is healthy; the evidence points to representation and signal.'],
  ['Curricula from altered states (e.g. low life)', 'Excluded: they would change game behavior, and the engine can\'t start mid-game.'],
  ['Merging identical mana-payment choices', 'Excluded by owner ruling: payment choices stay with the agent.'],
]

function Experiments() {
  return (
    <section id="experiments">
      <div className="kicker">Stage 9</div>
      <h2>Methodology Experiments</h2>
      <p className="intro">
        Methodology changes are screened on the 4-deck league, each arm from scratch, and read against the v2 baselines
        at matched ages. The published runs of the earlier screens were deleted when the engine fixes voided their
        checkpoints; their results live on as the ledger below.
      </p>

      <h3 className="sub">How an experiment is read</h3>
      <Card>
        <ul style={{ color: '#b8c0d0', paddingLeft: 20, fontSize: 13, margin: 0 }}>
          <li><b>Two runs per arm.</b> Identical configurations differ by about 4 to 5 points from run to run — the{' '}
            <Term k="noise_floor">noise floor</Term>, larger than most effects — so a single-seed difference below it can't be read.</li>
          <li><b>The decision rule is registered before looking.</b></li>
          <li><b>Matched ages:</b> every arm is read against a control at the same games/deck, per deck and pooled,
            reporting how many decks agree in sign.</li>
          <li><b>Never one snapshot:</b> neighbouring snapshots differ by several points, so adjacent ids are pooled.</li>
          <li><b>Quality beside strength:</b> relative strength can't see a blind spot the whole population shares, so the
            quality probes are read beside every strength reading.</li>
          <li><b>A health gate before a full run:</b> a new architecture first trains to 5k games/deck and must pass:</li>
        </ul>
        <div style={{ marginTop: 10 }}><DataTable head={['5k-game health gate', 'Threshold']} rows={HEALTH_GATE} /></div>
      </Card>

      <h3 className="sub">The current program</h3>
      <Card>
        <ol style={{ color: '#b8c0d0', paddingLeft: 20, fontSize: 13, margin: 0 }}>
          <li><b>Baselines:</b> <code>small_v2</code>, then <code>small_v2_b</code>, from scratch on the current engine,
            49,920 games/deck each (520 iterations of 96, about 10 to 11 hours each), each followed by its quality
            probes and policy movement. Every later arm is read against both. Planned once both finish: a frozen
            reference set per run (a snapshot near 20k and the final one).</li>
          <li><b>P4, exploitability:</b> for each deck, a learner starts from <code>small_v2</code>'s final agent and
            trains 19,968 games at a flat 2e-4 against the frozen final agents only, read every 2,496 games with 300
            games per frozen opponent.</li>
          <li><b>Memory — a public record of the whole game:</b> the engine keeps a per-player record of public events
            (casts, triggers, zone moves, draws, reveals, combat, life, …), each carrying only what that player may see;
            the network's card tokens attend over it, and the GRU stays. The owner settled who sees what on 2026-12-24:
            a card is known only as it enters a hand in view; a library move's count and position are public, its cards
            not, unless revealed. Tested by the health gate, then two runs to 49,920 games/deck. <b>Rule, registered
            2026-12-24 before any result:</b> S is the memory arm's pooled mirror score against the two baselines at 50k
            (<code>compare_arms.py</code> over the four arm-by-baseline pairings, ids 257–259, 300 games each: 14,400
            games). Pass if S ≥ 55% (50% plus the baselines' own gap N, if N is over 5 points), all four pairings are
            above 50%, and at least 3 of 4 decks are above 50%. A pass is credited to the record only if memory probes
            decode what only the record holds better from the arm's networks than from the baselines'. Anything else
            is a fail.</li>
          <li><b>The opponent's hand as an auxiliary target:</b> a head predicts it from the record; the true hand is a
            training label only, never an input.</li>
          <li><b>Then P5, P7, P6:</b> explicit decision context (a one-hot of the pending decision's kind, and a token
            flag for the object it concerns), throughput (batched inference, incremental observations), and a pilot of
            value-guided search.</li>
        </ol>
      </Card>
      <Callout kind="warn" title="Unauthorized deviations wait for a gap between experiments">
        An experiment's arms and baselines must play the same game, so known unauthorized deviations (today, D-72, D-74, D-78 and D-82) are
        fixed together between experiments, at a point the owner chooses — not mid-program.
      </Callout>

      <h3 className="sub">Settled</h3>
      <Card><DataTable head={['Idea', 'Result']} rows={SETTLED.map(([n, d]) => [<b>{n}</b>, d])} /></Card>
      <p className="hint">Scores are head-to-head at matched ages unless stated; the full ledger and the open work are in the repo's <code>docs/PLAN.md</code>.</p>
    </section>
  )
}

// Links from the stats page (and glossary terms) arrive as /methodology#<id>. A client-side navigation doesn't
// scroll to the hash by itself, and the target may sit inside a collapsed <details>, so open its ancestors first.
function useHashTarget() {
  const { hash } = useLocation()
  useEffect(() => {
    const el = hash && document.getElementById(decodeURIComponent(hash.slice(1)))
    if (!el) return
    for (let d = el.closest('details'); d; d = d.parentElement?.closest('details')) d.open = true
    el.scrollIntoView({ block: 'start' })
  }, [hash])
}

export default function Methodology() {
  useHashTarget()
  return (
    <div className="meth">
      <Header title="Training Methodology" subtitle="How self-play, the model, and PPO fit together." current="/methodology" />
      <div className="toc">{TOC.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}</div>
      <main>
        <Overview />
        <Game />
        <League />
        <Model />
        <Actions />
        <Reward />
        <Ppo />
        <Mulligan />
        <Validation />
        <Config />
        <Experiments />
      </main>
      <footer>
        Describes the training path (deploy_reward_v6) as implemented in engine/, rl/, src/evaluation/, src/validation/ and src/analysis/eval/, and the program in docs/PLAN.md. Numbers reflect the configs in training_configs/ and the current source — not a simplified approximation of it.
      </footer>
    </div>
  )
}
