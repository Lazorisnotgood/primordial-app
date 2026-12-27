# How the music is made

The score is text: `Primordial/Web/js/music.js`. The scripts in this folder play it with recordings of real instruments and write one file per song to `Primordial/Web/assets/music/`. Each file is an MP3 wrapped in a small script, so the game can load it without network calls, also in the iPhone app.

Every chapter has two recordings that run in step: the song, and a layer of low strings and drums (`-tense`) that fades in as danger rises. A recording is about 4 seconds longer than the song. In the game, that ring of the last notes plays over the start of the next round.

You only need this if you change a tune, a chord, a player or the sound.

## Once: get the instruments

You need Python 3.10 or newer, Node.js, ffmpeg, fluidsynth and about 8 GB of disk space.

```sh
pip install numpy scipy soundfile pyloudnorm mido

# strings, winds, harp, drums (CC0, 5 GB)
git clone --depth 1 https://github.com/sgossner/VSCO-2-CE

# piano, four strengths (Salamander Grand Piano by Alexander Holm, CC BY 3.0)
mkdir piano
for v in 3 5 8 11; do npm pack @audio-samples/piano-velocity$v && mkdir piano/v$v && tar -xzf audio-samples-piano-velocity$v-*.tgz -C piano/v$v; done

# choir (MIT). On Ubuntu and Debian:
sudo apt install musescore-general-soundfont-lossless

python music/instruments.py VSCO-2-CE piano /usr/share/sounds/sf2/MuseScore_General_Full.sf2 instruments.pkl
```

`instruments.py` measures every recording: which note it really plays, where the sound starts, and how loud it is.

## Every time

```sh
python music/render.py instruments.pkl soup --wav .   # one song, or all of them without a name
python music/listen.py . soup                         # measures soup.wav
npm test                                              # length, size, and whether the files match the score
```

`listen.py` finds wrong notes, a buried melody, clicks and a bad loop. It can't tell you if the music is beautiful. Please listen to `soup.wav` before you send it, on headphones and on a phone.
