// Verbatim entries of Kingmaker Tools' dist/events.json (cult-activity, plague, the-rampage-of-the-owlbear).
export const REAL_EVENTS = [
  {
    "id": "cult-activity",
    "name": "events.cult-activity.name",
    "modifier": 1,
    "traits": [
      "continuous",
      "dangerous",
      "settlement"
    ],
    "location": "events.cult-activity.location",
    "description": "events.cult-activity.description",
    "stages": [
      {
        "leader": "magister",
        "skills": [
          "intrigue"
        ],
        "criticalSuccess": {
          "msg": "events.cult-activity.stage-0.criticalSuccess.msg",
          "modifiers": [
            {
              "value": 5,
              "type": "untyped",
              "name": "events.cult-activity.stage-0.criticalSuccess.modifiers.folkloreBonus.name",
              "buttonLabel": "events.cult-activity.stage-0.criticalSuccess.modifiers.folkloreBonus.buttonLabel",
              "enabled": true,
              "applyIf": [
                {
                  "eq": [
                    "@skill",
                    "folklore"
                  ]
                },
                {
                  "eq": [
                    "@event",
                    "cult-activity"
                  ]
                }
              ]
            }
          ]
        },
        "success": {
          "msg": "events.cult-activity.stage-0.success.msg"
        },
        "failure": {
          "msg": "events.cult-activity.stage-0.failure.msg"
        },
        "criticalFailure": {
          "msg": "events.cult-activity.stage-0.criticalFailure.msg"
        }
      },
      {
        "leader": "magister",
        "skills": [
          "folklore"
        ],
        "criticalSuccess": {
          "msg": "events.cult-activity.stage-1.criticalSuccess.msg"
        },
        "success": {
          "msg": "events.cult-activity.stage-1.success.msg"
        },
        "failure": {
          "msg": "events.cult-activity.stage-1.failure.msg"
        },
        "criticalFailure": {
          "msg": "events.cult-activity.stage-1.criticalFailure.msg"
        }
      }
    ],
    "resolution": "events.cult-activity.resolution",
    "resolvedOn": [
      "criticalSuccess"
    ],
    "special": "events.cult-activity.special",
    "modifiers": [
      {
        "type": "item",
        "value": -2,
        "buttonLabel": "events.cult-activity.modifiers.sewerSystem.buttonLabel",
        "name": "events.cult-activity.modifiers.sewerSystem.name",
        "enabled": true,
        "applyIf": [
          {
            "in": [
              "sewer-system",
              "@structures"
            ]
          },
          {
            "eq": [
              "@skill",
              "intrigue"
            ]
          }
        ]
      },
      {
        "type": "untyped",
        "value": -1,
        "buttonLabel": "events.cult-activity.modifiers.dangerousCult.buttonLabel",
        "name": "events.cult-activity.modifiers.dangerousCult.name",
        "enabled": false
      },
      {
        "type": "untyped",
        "value": -2,
        "buttonLabel": "events.cult-activity.modifiers.evenMoreDangerousCult.buttonLabel",
        "name": "events.cult-activity.modifiers.evenMoreDangerousCult.name",
        "enabled": false
      }
    ]
  },
  {
    "id": "plague",
    "name": "events.plague.name",
    "modifier": 1,
    "traits": [
      "continuous",
      "dangerous",
      "settlement"
    ],
    "globalModifiers": [
      {
        "type": "status",
        "name": "events.plague.modifiers.affectedByPlague.name",
        "buttonLabel": "events.plague.modifiers.affectedByPlague.buttonLabel",
        "value": -2,
        "enabled": true,
        "applyIf": [
          {
            "eq": [
              "@phase",
              "civic"
            ]
          },
          {
            "in": [
              "plague",
              "@settlementEvents"
            ]
          },
          {
            "not": {
              "in": [
                "sewer-system",
                "@structures"
              ]
            }
          }
        ]
      }
    ],
    "location": "events.plague.location",
    "description": "events.plague.description",
    "modifiers": [
      {
        "type": "item",
        "name": "events.plague.modifiers.noDump.name",
        "buttonLabel": "events.plague.modifiers.noDump.buttonLabel",
        "value": -4,
        "enabled": true,
        "applyIf": [
          {
            "not": {
              "in": [
                "dump",
                "@structures"
              ]
            }
          }
        ]
      },
      {
        "type": "item",
        "name": "events.plague.modifiers.hasSewerSystem.name",
        "buttonLabel": "events.plague.modifiers.hasSewerSystem.buttonLabel",
        "value": 2,
        "enabled": true,
        "applyIf": [
          {
            "in": [
              "sewer-system",
              "@structures"
            ]
          }
        ]
      }
    ],
    "stages": [
      {
        "leader": "ruler",
        "skills": [
          "defense"
        ],
        "criticalSuccess": {
          "msg": "events.plague.stage-0.criticalSuccess.msg"
        },
        "success": {
          "msg": "events.plague.stage-0.success.msg"
        },
        "failure": {
          "msg": "events.plague.stage-0.failure.msg"
        },
        "criticalFailure": {
          "msg": "events.plague.stage-0.criticalFailure.msg"
        }
      }
    ],
    "resolvedOn": [
      "criticalSuccess"
    ],
    "resolution": "events.plague.resolution",
    "special": "events.plague.special"
  },
  {
    "id": "the-rampage-of-the-owlbear",
    "name": "events.the-rampage-of-the-owlbear.name",
    "modifier": 4,
    "traits": [
      "dangerous",
      "settlement"
    ],
    "location": "events.the-rampage-of-the-owlbear.location",
    "description": "events.the-rampage-of-the-owlbear.description",
    "modifiers": [
      {
        "name": "events.the-rampage-of-the-owlbear.modifiers.onlyWaterBorders.name",
        "buttonLabel": "events.the-rampage-of-the-owlbear.modifiers.onlyWaterBorders.buttonLabel",
        "value": 0,
        "enabled": true,
        "applyIf": [
          {
            "eq": [
              "@waterBorders",
              4
            ]
          }
        ],
        "type": "untyped",
        "upgradeResults": [
          {
            "upgrade": "criticalFailure"
          },
          {
            "upgrade": "failure"
          },
          {
            "upgrade": "success"
          }
        ]
      }
    ],
    "stages": [
      {
        "leader": "warden",
        "skills": [
          "defense"
        ],
        "criticalSuccess": {
          "msg": "events.the-rampage-of-the-owlbear.stage-0.criticalSuccess.msg"
        },
        "success": {
          "msg": "events.the-rampage-of-the-owlbear.stage-0.success.msg"
        },
        "failure": {
          "msg": "events.the-rampage-of-the-owlbear.stage-0.failure.msg"
        },
        "criticalFailure": {
          "msg": "events.the-rampage-of-the-owlbear.stage-0.criticalFailure.msg"
        }
      }
    ],
    "resolution": "events.the-rampage-of-the-owlbear.resolution"
  }
];
