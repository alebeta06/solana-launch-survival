# H-TM: tokens/multi frente a tokens/{mint}/pools

Generado por `scripts/pipeline/htm-compare.ts` el 2026-12-06T18:40:25.411Z. Datos: `data/derived/htm/htm-report.json`.

**Decisión: NO se acepta H-TM → R1** (regla estricta). 43 tokens with volume outside curve and destination (≥ 10): needs ≥ 99 % same set (369/402) and 100 % of the volume tokens covered (10/43).

| n | valor |
|---|---|
| tokens comparados | 402 (muestra 102 + punta a punta 300) |
| con pools extra según tokens/{mint}/pools | 43 |
| con pools extra según tokens/multi | 10 |
| con volumen fuera de la curva y el destino | 43 |
| mismo conjunto de pools extra | 369 (91.79 %) |
| tokens/multi pierde un pool con volumen (k) | 33 |
| tokens/{mint}/pools pierde un pool con volumen | 0 |
| token ausente en tokens/multi | 0 |
| tokens/multi con 1 solo pool en top_pools | 402 |
| base desconocida / volumen desconocido | 0 / 0 |
| `o` (pools extra por token, tokens/{mint}/pools, solo punta a punta) | 22 / 300 = 0.073 |

## Discrepancias (33)

| token | launchpad | conjunto | solo en tp | solo en tm | perdidos por tm (con volumen) | notas |
|---|---|---|---|---|---|---|
| `7bNueUQTmVagnov88Pj5CUY4mVN3izSuyxQbd87Fmoon` | meteora-dbc | sample | A5ZPybCvGewpFeeRWUpZVxBc5pGSoTnYxiBdjayTPvjR | — | A5ZPybCvGewpFeeRWUpZVxBc5pGSoTnYxiBdjayTPvjR | top_pools = 1 |
| `Gf9hX5c6E2k78kmMuvB8qc5hWMEyXTrnJ8GwRVpeHfv9` | meteora-dbc | sample | Ho5Cke1vcypsscF79vcMboML9tpH9teerGJwupe9zrLK | — | Ho5Cke1vcypsscF79vcMboML9tpH9teerGJwupe9zrLK | top_pools = 1 |
| `9zSsWtdEJ3FTqziW14HvdTDa7wAZtCzZ6d5AZ65YtH8u` | meteora-dbc | sample | GXLw7aqwreaF7LXw4ME5NTyKcN8M89HEsnoGKXmRrmzh | — | GXLw7aqwreaF7LXw4ME5NTyKcN8M89HEsnoGKXmRrmzh | top_pools = 1 |
| `FZX8g3uKvWAHAVcqxd8CU8pkS9dav1V2QHXfy2zfNi5t` | meteora-dbc | sample | 2APZpsVxfqhJGDD6217e1zAngfHUg3NQV7WwCzkJP839 | — | 2APZpsVxfqhJGDD6217e1zAngfHUg3NQV7WwCzkJP839 | top_pools = 1 |
| `2a4SZmHF9aXBCUVzqXp1RMhqCxzmdwrdsbL6S63Vfour` | meteora-dbc | sample | AUTXD7e6maWDjowZgKjxfTWGrn57KyunvP8UdHmvZQWN | — | AUTXD7e6maWDjowZgKjxfTWGrn57KyunvP8UdHmvZQWN | top_pools = 1 |
| `B2ZRWKYcSXhjowAXvm8QHatSTTSejd8UDr7W3XVH6svd` | meteora-dbc | sample | EZRD1Jj4VbfewKmEXGLBbVySH5PAyHTsiFPaFY8XRW5w | — | EZRD1Jj4VbfewKmEXGLBbVySH5PAyHTsiFPaFY8XRW5w | top_pools = 1 |
| `G8tLxmkadfFDyrPZebvGYucNzXcmn8qiNuzoYJsdNYeY` | meteora-dbc | sample | 25Khmn5tr7vuJwBRCMa6pRfcTDN7PyasiwyVeR9Gh1z6 | — | 25Khmn5tr7vuJwBRCMa6pRfcTDN7PyasiwyVeR9Gh1z6 | top_pools = 1 |
| `7sGBPoiQyxybw6TC7PuRgco4fi36nk4zvZB9ny1Cfour` | meteora-dbc | sample | 6UqLe6t8og2h6o2hfB6k3AVdYzUQXpSUqrx2yXQTv2L | — | 6UqLe6t8og2h6o2hfB6k3AVdYzUQXpSUqrx2yXQTv2L | top_pools = 1 |
| `4SxaNZYLKrwAGkFoobfFVrub8wRfQapciKLSccrXoKFi` | meteora-dbc | sample | CGSX3721YM7pHvNwTMkNDRn6BSnKd2Gh8usTKMqLBEWP | — | CGSX3721YM7pHvNwTMkNDRn6BSnKd2Gh8usTKMqLBEWP | top_pools = 1 |
| `HCnvnxJKrTqWC7HrZH5RXAxpHyUs24VgWGjo2sBxzUcJ` | stonkfun | sample | J2aRVMHjqLxGTEMfkpxPRUbh5SxFvBEKnqV9U9KwNXUS | — | J2aRVMHjqLxGTEMfkpxPRUbh5SxFvBEKnqV9U9KwNXUS | top_pools = 1 |
| `8AYRTqCYQD8mUsFF3jaUDmpobmsuqArFkYv1Rzunbonk` | letsbonk-fun | sample | 4vaNXnPQzWoTmiF3pRYJtv7kWw3CL6GmYEoEP7BtNtiS | — | 4vaNXnPQzWoTmiF3pRYJtv7kWw3CL6GmYEoEP7BtNtiS | top_pools = 1 |
| `3kqgf9NnbSzRR6ut87kZnQWC6KgyHiRxZb4DacKTi91Q` | meteora-dbc | sample | DpqEZemK6XjqJm7SXcALDZs1YoX2rSd8hFfyJkmBznX3 | — | DpqEZemK6XjqJm7SXcALDZs1YoX2rSd8hFfyJkmBznX3 | top_pools = 1 |
| `4Yd2JvUXgNoy6JAGftYyV9PsDw3ykEtnruZq7MGE1JWb` | meteora-dbc | sample | 6P6vGwSxF8DHGwXufukbxu7598xd18aR68HnjWaQwuXi | — | 6P6vGwSxF8DHGwXufukbxu7598xd18aR68HnjWaQwuXi | top_pools = 1 |
| `BDUNNqJitsrrnZ1Q2KLEaktknAdVuerQuy18deFzPRYr` | meteora-dbc | sample | Cs7pBaPvuHRdYEQnzKNytYEZbLHbdJaF3BQv3eVNTWPA | — | Cs7pBaPvuHRdYEQnzKNytYEZbLHbdJaF3BQv3eVNTWPA | top_pools = 1 |
| `26edDMumtH2mxj1Uj8j3mHvxL2LXWi5qHMSmrB6EQq8J` | meteora-dbc | sample | 4BUervV9z3McJLDU29YpEDX2criJueMzA1w9dDNjbqr2 | — | 4BUervV9z3McJLDU29YpEDX2criJueMzA1w9dDNjbqr2 | top_pools = 1 |
| `FfpFYBVWHHHmAvh67A1xrQxZNGvURSvMzUjyFNPfLoat` | raydium-launchlab | sample | 6UTNJPJCoxg5mKYkFJQ4fgGdeSXCRwJGW5DgHxKAiYSo 6XQWBZykBCUaP1eDELn22qvVfkkvnXUW7h1B4yXsshp5 7TkHQjLwEQS7hd1o34ShdvsDaAxeGt9LppX8KLzGY79J A8BcSTBs8mjdyUWMdpZqNxKAtRsj7ewE3NY8xCTeKYEA AWG4dGLvoFiPEgEi6A3XoxsYcEWenMGM9WYMmDB5oqN5 FJrtn7nriPpjQFmG3JaiXmExGgX1DQnmtH23pC72GMUr YMFqcruqzithwX9nJVLqoStqCcDLcHyLPmMEk3KZtV7 | — | 6UTNJPJCoxg5mKYkFJQ4fgGdeSXCRwJGW5DgHxKAiYSo 6XQWBZykBCUaP1eDELn22qvVfkkvnXUW7h1B4yXsshp5 7TkHQjLwEQS7hd1o34ShdvsDaAxeGt9LppX8KLzGY79J A8BcSTBs8mjdyUWMdpZqNxKAtRsj7ewE3NY8xCTeKYEA AWG4dGLvoFiPEgEi6A3XoxsYcEWenMGM9WYMmDB5oqN5 FJrtn7nriPpjQFmG3JaiXmExGgX1DQnmtH23pC72GMUr YMFqcruqzithwX9nJVLqoStqCcDLcHyLPmMEk3KZtV7 | top_pools = 1 |
| `9K3onRpTneznH5zHYeEbGvF8BNLZ4yskma4KnmqFAiFG` | stonkfun | sample | 4oPvPU67rVqjPBMsfpE7bUUWM9k1G9PxcrdYBuVw1A7d 5CTxW9JzxcLCcBwY4TfeUBj3B4gxgYsYyWiNVMGxoGwh HvkZdNEuQCUsVBMGVMGHkE4Mi1QjpDTdJZnMA5SxuYoM | — | 4oPvPU67rVqjPBMsfpE7bUUWM9k1G9PxcrdYBuVw1A7d 5CTxW9JzxcLCcBwY4TfeUBj3B4gxgYsYyWiNVMGxoGwh HvkZdNEuQCUsVBMGVMGHkE4Mi1QjpDTdJZnMA5SxuYoM | top_pools = 1 |
| `8tvLjXcytnMckhuwYkoJwNzFjoXw1YAcD9Afe1DMjksf` | meteora-dbc | e2e | 36BuH6MoJW8D9SXxnu9jM3hNZbfDqoXZyQpq8rxiw3HH | — | 36BuH6MoJW8D9SXxnu9jM3hNZbfDqoXZyQpq8rxiw3HH | top_pools = 1 |
| `8C5Jr1gjVEZGxAMZDegjCFLGKfVGcRwXJ6VXy9Nu8g4D` | meteora-dbc | e2e | BsRQQAaADgzk1TEXn4V6rHZVjRzDikHiZmpdaqiXHkdb | — | BsRQQAaADgzk1TEXn4V6rHZVjRzDikHiZmpdaqiXHkdb | top_pools = 1 |
| `GqAg6znqsijSFjTV8aMN1zS6qqEY1fS6D69Bmud2QpgL` | meteora-dbc | e2e | CJ3hauZP3WQdg23vUNtMgegjjyXfLwSELUxP6jvHwsRq | — | CJ3hauZP3WQdg23vUNtMgegjjyXfLwSELUxP6jvHwsRq | top_pools = 1 |
| `ETNQL1Hth6Y97zvqPhVHeDoCYnRrjPJFCY52Wr97vMFQ` | meteora-dbc | e2e | BVJoc87smNYXxpCuzx7uefxYCbmTbs5or1dmiHLQ8uWA | — | BVJoc87smNYXxpCuzx7uefxYCbmTbs5or1dmiHLQ8uWA | top_pools = 1 |
| `FF4GMo2bXu9i8JSwBB11ARG1Vb7QrRm7tfBbfkSAsJYs` | meteora-dbc | e2e | 6GKo4aRu5Wg2FPEWhL49DRJ5GEbhAMC6W6NvB6VMacFF | — | 6GKo4aRu5Wg2FPEWhL49DRJ5GEbhAMC6W6NvB6VMacFF | top_pools = 1 |
| `CqsYPYDdjtzuKvvQ9E2VrHYDpD3WoGKX4TDU7GKviPXj` | meteora-dbc | e2e | 8DdYkySyL1uJu3Wb9QvtuscuLdiZLqHHV1TS33kpQiia | — | 8DdYkySyL1uJu3Wb9QvtuscuLdiZLqHHV1TS33kpQiia | top_pools = 1 |
| `CtJxjaWEY5t4DFSvdYGzz11ZHnU5HMdo3coSWd8taNpw` | meteora-dbc | e2e | CyWRg2PT7VWtbgE1Gnw1rhC9tsPaqWmQZbZanVfpdxRH | — | CyWRg2PT7VWtbgE1Gnw1rhC9tsPaqWmQZbZanVfpdxRH | top_pools = 1 |
| `14epnC9hbXQXeScFYKq6vAwbQSEfBF2aaWngK5J3h3VK` | meteora-dbc | e2e | AmzrtDdqk4xQ2nKqPfFVpQ16AgoyNvCRUAdBNFu5k9VK | — | AmzrtDdqk4xQ2nKqPfFVpQ16AgoyNvCRUAdBNFu5k9VK | top_pools = 1 |
| `5UMhmkLVTdS4dVhUi3X1DpExywudQd1H4FtWycNbqe4z` | meteora-dbc | e2e | GA5u5yryPUWKtEek9XssUHJU5XauLkQ4Eiy1PfnJsANd | — | GA5u5yryPUWKtEek9XssUHJU5XauLkQ4Eiy1PfnJsANd | top_pools = 1 |
| `E6CEbnYxmNgAdojsfmiuvJv46kdwBLjEDEXaZXND4ENi` | meteora-dbc | e2e | H1LtyStKojK1CLtgr8ichakMYEZQhn3dzHDC9pG5Jyrf | — | H1LtyStKojK1CLtgr8ichakMYEZQhn3dzHDC9pG5Jyrf | top_pools = 1 |
| `HQPw2LdataC7YiKSX9mwFaDGpZnW9C4S88nCgCxDZFXz` | meteora-dbc | e2e | 6PRfiztMjtsgQgo7DF5JgFgZVCzZ26AaKxhMmfDJdpcD | — | 6PRfiztMjtsgQgo7DF5JgFgZVCzZ26AaKxhMmfDJdpcD | top_pools = 1 |
| `BN9CTywREbgmj55E7HFrdFavVYfBD9Z4NDVQTFQ7tLsc` | meteora-dbc | e2e | 9UHHRFbgBPdRf9GyZfhzne38mX1vmtuS7Cp67k6ZF1LW | — | 9UHHRFbgBPdRf9GyZfhzne38mX1vmtuS7Cp67k6ZF1LW | top_pools = 1 |
| `4MrB3Y5XtwF7Uvr85Pr7FpWj294QkHfexngwTs2MGMcS` | meteora-dbc | e2e | 4b9goqkoACVruhxonpnTw6eBMubQrLzmScsuaYnBZkq2 | — | 4b9goqkoACVruhxonpnTw6eBMubQrLzmScsuaYnBZkq2 | top_pools = 1 |
| `Gfunro4uV6emb2hkV2ST2DwZzqfHAKagsGAX3K2nbbKg` | meteora-dbc | e2e | 69ypPxFJvLERnw5vbTpu5pmRMjnWWmV1FZCiunyuVbo3 | — | 69ypPxFJvLERnw5vbTpu5pmRMjnWWmV1FZCiunyuVbo3 | top_pools = 1 |
| `DuZPfXqEbbjCTjs2jS9HuRt9XQmdmkVxEp9zYf9vpump` | pump-fun | e2e | 96eEP8C9ZHZxJxXYkrAC8TqeTKD7WZMQy1HbFVVCwezq | — | 96eEP8C9ZHZxJxXYkrAC8TqeTKD7WZMQy1HbFVVCwezq | top_pools = 1 |
| `FMZhj8kYpHdDtRzxuRZyJPemaj26xVgh9CG9ASNoo2dx` | stonkfun | e2e | 8rKQAKmdLC6cra6PQ7zbtYxQwAwuZNMrXaH77iE3Fk6d AnGJBBEYNwnPCssMNvZtPPETQv1SYwbBKDpXrVtCRZ7v BgifEsfJU9W1zFFfKFoyqzb9FpTBLyFXRMAEjiwQUUDp | — | 8rKQAKmdLC6cra6PQ7zbtYxQwAwuZNMrXaH77iE3Fk6d AnGJBBEYNwnPCssMNvZtPPETQv1SYwbBKDpXrVtCRZ7v BgifEsfJU9W1zFFfKFoyqzb9FpTBLyFXRMAEjiwQUUDp | top_pools = 1 |
