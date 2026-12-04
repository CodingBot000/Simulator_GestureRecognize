# Third-party notices

Gesture Lab is an independent implementation. It uses path resampling, template distance, and greedy point-cloud matching as described in academic work. It does not incorporate the authors' JavaScript or C# source files.

- Jacob O. Wobbrock, Andrew D. Wilson, and Yang Li. *Gestures without libraries, toolkits or training: A $1 recognizer for user interface prototypes*. UIST 2007. [University of Washington project page](https://depts.washington.edu/acelab/proj/dollar/index.html).
- Radu-Daniel Vatavu, Lisa Anthony, and Jacob O. Wobbrock. *Gestures as point clouds: A $P recognizer for user interface prototypes*. ICMI 2012. [University of Washington project page](https://depts.washington.edu/madlab/proj/dollar/pdollar.html).

The upstream recognizer source distributions identify a New BSD license. Gesture Lab ships its own ordered matcher, $P adapter, raw template coordinates, layout, and vector artwork.

The browser bundle includes React, React DOM, and Scheduler under the MIT license below. Build and test dependencies are listed with resolved versions and license identifiers in `package-lock.json`. Their full notices are provided in the installed packages. Keep the upstream notices with any redistributed dependency source or bundle.

## React, React DOM, and Scheduler

```text
MIT License

Copyright (c) Meta Platforms, Inc. and affiliates.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
