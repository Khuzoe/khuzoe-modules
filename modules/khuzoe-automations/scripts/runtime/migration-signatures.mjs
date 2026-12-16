// Reviewed automation signatures, with no character data or macro bodies.
export const keyForItem=i=>[i?.system?.source?.rules,i?.type,i?.system?.identifier].join(":");
export const reviewed=Object.freeze({
  // Verified 2024 Premades imports with a single cast and matching 2014
  // Khuzoe helper activities. Never infer cross-edition safety by name.
  "2024:spell:protection-from-evil-and-good": {
    "modelRules": "2014",
    "model": "03aed34bee506a2e8fae684b50ff378284342dfd0153a82087c627a968e7387c",
    "inputs": ["e4a3aeacea507728bf1ab4554034598dbb8d0121f7f71bbfc4fc8023bd8da1bf", "e9e2a0679ec81aca41e17f6ce38364e5a90738b2b27594d2224ff472b3d121d7"]
  },
  "2024:spell:sanctuary": {
    "modelRules": "2014",
    "model": "045f85b5aad2956f340530a651c16f14231d441d5f4661ea68c690862a2ef183",
    "inputs": ["3bace2da8a8ae5a33868dcfdccc1c0a781af76b2e3a7d13b41a8a969ab479218", "6eb6828941d9b942eb7742a63ff29309c0153306f5fdf6525e2c6d24b9d04bd1"]
  },
  "2024:spell:misty-step": {
    "modelRules": "2014",
    "model": "45ecdbb83d8999f5bb12812afc30dc2a6a7a6005f5b83606f511cb2d713ca54b",
    "inputs": ["680956f11332a81340267c2ef5ff513d9f511a263a4a3cb7467037c31335427a", "1ec3a13eb70b31ba4d94056d9730fd8efb911813881abd842b4407aeddb5dcdc"]
  },
  "2024:spell:detect-magic": {
    "modelRules": "2014",
    "model": "0d803b9c72c8f683a7537afbf6cf77b61bbd9efa1df9ae601e991312426c2d98",
    "inputs": ["eaa626c031ce8028f4d3469b1b353ed47f01921e042b596a1288e0e1c0753fb2", "759a3854810e72ca5a0903ac0febbd5230974078a0c95d15f0cc924a56320909"]
  },
  "2024:spell:magic-missile": {
    "modelRules": "2014",
    "model": "33ce1d20cab4e9ab3c01c528a7efa3447187da6d10265b26025b6f5a80ca1432",
    "inputs": ["42e8632bfd9f00b063c7d03a8211b71b547c521e5ab37699022fd182c3045173", "0f19f2112b7d1906006f5a7cf4166d9ab79047e4f2f9758232fd005e30ef9976"]
  },
  "2014:spell:light": {
    "model": null,
    "inputs": [
      "e27ac15f4c32af83ee92e00c9c7898575021d3597caee7bd3d2e2b24c0991860",
      "3e1d4fe4bf34c6977979541ae5fb4a5ae994b4e8ddd5ffb7bb69ca03adae70b3"
    ]
  },
  "2014:spell:detect-magic": {
    "model": "0d803b9c72c8f683a7537afbf6cf77b61bbd9efa1df9ae601e991312426c2d98",
    "inputs": [
      "a8460c5778998780eb04633f000e02687d4bfe9a8c1e3e89be71ccaa9c9d676f",
      "8707ef8b8312a48b6dd39c0b36a9a1ccefddb6ec77eaa3335332e9035bf80d3b"
    ]
  },
  "2014:spell:bless": {
    "model": "16a72eacd0c933f4e00ade44abbc27ea4a2988216c8cf6b4419e03877ea54b4e",
    "inputs": [
      "307be6561bd009d38213459404755777d1ed8785e26298c8ea59416bba17e2ab"
    ]
  },
  "2014:spell:guiding-bolt": {
    "model": "088fafad322a1d2e31409eb3fb9d87bf24f12d1ea31c24528b8d3a63e4437c65",
    "inputs": [
      "a76c76cb0dd147e175d1a781d297641ba4cedf00b5440aa0d07728324ae4fb18"
    ]
  },
  "2014:spell:protection-from-evil-and-good": {
    "model": "5b3736ebe138d52a2115068041d74d4e3a762cc053bea462c4c56f4ac8b68b7b",
    "inputs": [
      "64ac8c35b168f5c0cd868974a9bc578eba8ac5d2bd5118d3e8f35027365b5cfa"
    ]
  },
  "2014:spell:sanctuary": {
    "model": "045f85b5aad2956f340530a651c16f14231d441d5f4661ea68c690862a2ef183",
    "inputs": [
      "e6ce8d7de6030a4f27d764f69fd4bdc4cad9b3919f7114d49f5914b0a73b0e43"
    ]
  },
  "2014:spell:shield-of-faith": {
    "model": "55c830c68bfc284404c0f79751b9d11b204c0b90cbc7f656cceb0d855247dc34",
    "inputs": [
      "f70f2879d69eacf4ad4148727eb549cbf4d2f51f34c1abb18b5557e8f63f80a2"
    ]
  },
  "2014:spell:aid": {
    "model": "2ba36d2a2a2ac98c2ce92b464359339254c67247b058298bde08bc9ded670ca2",
    "inputs": [
      "0db524e4777df3e9cd89b510a6c9ee6aa47f2ef79239b6edfd90c7b906d8c418"
    ]
  },
  "2014:spell:hold-person": {
    "model": "1bc973a05fb97ff7fe37c80e19750f60f48d0a340171b17c1e46d75e295ae24b",
    "inputs": [
      "4cec610f7065acbe5ba9e72a4fb6f574e1a628e2d39508c0c0bfc2d71214b04b"
    ]
  },
  "2014:spell:silence": {
    "model": null,
    "inputs": [
      "d900b66d89c13710f4eeb7aa4e4c99c7bf7db05596e804a71958a3f4aef8877d"
    ]
  },
  "2014:spell:warding-bond": {
    "model": "a246715ff2deccf5500c55720c7293927400b1b03176eddf0b95d1ffd26bc07e",
    "inputs": [
      "f38e51118f7f2f8f4f5e3c33df832995713b5fba532773b3e6caf4a4058e530d"
    ]
  },
  "2014:spell:borrowed-knowledge": {
    "model": "8b872ae39aa475ba13caf656bcdb215d27a9eb0b0b3f8f123580244ee4099721",
    "inputs": [
      "38b678dda7ef30ab09ab3c0087cec328cec17aedb6dc2653c55a7c4a1110042e"
    ]
  },
  "2014:spell:beacon-of-hope": {
    "model": "4dc26c57000e858b1c41a5fb534788def4ec83c01935cf99a9471aeb3ab43591",
    "inputs": [
      "841781361d0e8bf4580ae61a0fbe9a6558e7918fed8c325ecffed944044c7ca7"
    ]
  },
  "2014:spell:life-transference": {
    "model": "4b17039db1f9953540c24238c509ff605d37db8b94a8c3ba7e8dd7d5b0217af9",
    "inputs": [
      "9b2e178aaac5626dc50cff0768888b5a640d0d1906f64ca4c0a584254ccb18c0"
    ]
  },
  "2014:spell:guidance": {
    "model": null,
    "inputs": [
      "4084ae7be9b3298844be2024c1859164c16e525f1057d970626d284c79aa9d2f"
    ]
  },
  "2014:spell:resistance": {
    "model": null,
    "inputs": [
      "b802e8a2fc4f9598e04f0760a50d0285fe22f9d886cff23da318a397ee253796"
    ]
  },
  "2014:spell:toll-the-dead": {
    "model": "bdf3a811bd142f230bc2b5b50db5c8b5ecb9ee9a4fb7160b7be18254b83c04f8",
    "inputs": [
      "02684c1b36e161781530ba00bb28301b7a50675225e172e48b6ca46f970bc52e"
    ]
  },
  "2014:spell:death-ward": {
    "model": "7c4b7804071af48705cf372deea0f0989f5b8eb41dc01275e10f856c3becb191",
    "inputs": [
      "89c312613d8cb244c16d6df13813c73c1bd7efb806ab3e8a397a30163a46330f"
    ]
  },
  "2014:spell:guardian-of-faith": {
    "model": "bb6b065ac4f01f3223fd2eb07e50de8939b56138d80381f5444dcc41ce0c46eb",
    "inputs": [
      "a5734a90f9daadc18de08ee6115ad5602baac7bd17aea34ec88ea198a7522807"
    ]
  }
});
