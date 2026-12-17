import { useState } from 'react';
const four = [
  [
    450,
    'Breathe in',
    'The piston moves down. The intake opens and air fills the growing space.',
    'Which way does the piston go next?',
    'Up. The trapped charge gets squeezed.',
  ],
  [
    630,
    'Squeeze',
    'The piston rises with the passages closed. It squeezes the mixture into a tiny space.',
    'Where does the air go?',
    'It stays in the cylinder and gets hotter as it is squeezed.',
  ],
  [
    45,
    'Make power',
    'The mixture burns and the hot gas pushes down. Follow the connecting rod to the spinning crankshaft.',
    'What turns the downward push into a spin?',
    'The rod pushes on a bend in the crankshaft, just like your foot pushes a bike pedal.',
  ],
  [
    270,
    'Breathe out',
    'The piston goes back up. The exhaust opens and the used gas leaves.',
    'How many turns did the crankshaft make?',
    'Two full turns. Now the piston is ready to draw in fresh air.',
  ],
] as const;
const two = [
  [
    50,
    'Make power',
    'Burning gas pushes the piston down. The crank turns underneath it.',
    'How often does it make power?',
    'Once every turn of the crankshaft.',
  ],
  [
    118,
    'Open the exhaust',
    'The piston uncovers an opening in the side of the cylinder. Hot gas can escape.',
    'Who opens the port?',
    'The moving edge of the piston does it.',
  ],
  [
    180,
    'Fill the cylinder',
    'Fresh gas enters through a transfer port and helps push the old gas out.',
    'Why are there no cams?',
    'The piston passes the openings itself.',
  ],
  [
    305,
    'Squeeze',
    'The piston moves up, covers the openings and squeezes the new charge.',
    'What happens after it gets to the top?',
    'Burning gas pushes the piston back down and the cycle starts again.',
  ],
] as const;
const rotorCycle = [
  [
    135,
    'Intake',
    'Follow the gold dot on rotor 1. Air enters as the space next to this face opens up.',
    'What opens the port?',
    'The edge of the rotor uncovers it as the rotor moves around the housing.',
  ],
  [
    405,
    'Compression',
    'The pocket closes and squeezes the charge. The three apex seals keep adjacent pockets apart.',
    'Why is the shaft offset?',
    'The offset lets the rotor centre orbit while each tip follows the housing.',
  ],
  [
    675,
    'Power',
    'Expanding gas pushes on the curved face and turns the eccentric shaft.',
    'How often does one rotor deliver power?',
    'Each face delivers power once every three shaft turns. With three faces, that gives one expansion per turn.',
  ],
  [
    945,
    'Exhaust',
    'The pocket shrinks as the rotor opens the exhaust port, pushing burnt gas out.',
    'How far has the rotor turned in one cycle?',
    'One complete revolution. The shaft has turned three times.',
  ],
] as const;
export function Learn({
  rotary = false,
  ported,
  show,
  finish,
  play,
  paused,
  turning,
}: {
  rotary?: boolean;
  ported: boolean;
  show: (degrees: number) => void;
  finish: () => void;
  play: () => void;
  paused: boolean;
  turning: boolean;
}) {
  const steps = rotary ? rotorCycle : ported ? two : four;
  const [current, set] = useState(-1);
  const [answer, reveal] = useState(false);
  function choose(i: number) {
    set(i);
    reveal(false);
    show(steps[i][0]);
  }
  const step = steps[current];
  return (
    <section className="lesson">
      <h3>{rotary ? 'Three faces, three shaft turns' : ported ? 'Two strokes, one turn' : 'Four strokes, two turns'}</h3>
      {current < 0 ? (
        <>
          <p>
            {rotary
              ? 'Follow one face of rotor 1 through 1,080° of shaft rotation. The coloured pockets show the four stages.'
              : 'Let’s look inside cylinder 1. Follow the piston as it moves up and down. Each stop shows a different part of the cycle.'}
          </p>
          <button className="start-lesson" onClick={() => choose(0)}>
            {rotary ? 'Start with rotor 1' : 'Start with cylinder 1'}
          </button>
        </>
      ) : (
        <>
          <div className="lesson-actions">
            {steps.map((s, i) => (
              <button key={s[0]} aria-pressed={paused && i === current} onClick={() => choose(i)}>
                {i + 1}. {s[1]}
              </button>
            ))}
          </div>
          {paused ? (
            <>
              <p>{step[2]}</p>
              <button className="quiz" aria-expanded={answer} onClick={() => reveal(!answer)}>
                {step[3]} <span>{answer ? '−' : '+'}</span>
              </button>
              {answer && <p>{step[4]}</p>}
              <button className="start-lesson" onClick={() => choose((current + 1) % 4)}>
                {current === 3 ? 'See it again' : 'Next step →'}
              </button>
              <button onClick={play}>Watch in slow motion</button>
            </>
          ) : (
            <>
              <p>
                {turning
                  ? rotary
                    ? 'Watch the rotor turn at one third of shaft speed. Choose any step to freeze it.'
                    : 'Watch the piston and crank move together. Choose any step to freeze it.'
                  : 'Resume the simulation in the top bar to watch the model move.'}
              </p>
              <button onClick={() => choose(current)}>Return to step {current + 1}</button>
            </>
          )}
          <button
            onClick={() => {
              finish();
              set(-1);
            }}
          >
            End lesson
          </button>
        </>
      )}
    </section>
  );
}
